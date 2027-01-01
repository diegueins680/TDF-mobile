import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useInfiniteQuery } from '@tanstack/react-query';
import { searchPartiesForSelector, type PartySelectorContext, type PartySelectorOption } from '../api/partySelector';
import { getAnalyticsClient } from '../analytics/posthog';
import {
  observePartySelectorSearch,
  recordPartySelectorAvatarFailure,
  recordPartySelectorSelection,
  recordPartySelectorSelectionFailure,
  type PartySelectorSelectionAction,
} from '../analytics/partySelectorTelemetry';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useAuth } from '../providers/AuthProvider';
import { useAppTheme } from '../theme/ThemeProvider';
import { useOptionalUserSettings } from '../providers/UserSettingsProvider';

const useEnglish = () => useOptionalUserSettings()?.locale?.startsWith('en') ?? false;

export type { PartySelectorOption } from '../api/partySelector';

type CommonProps = {
  excludedPartyIds?: number[];
  label?: string;
  context?: PartySelectorContext;
  scopeId?: string;
  initialQuery?: string;
};

type Props = CommonProps & {
  value: PartySelectorOption | null;
  onChange: (party: PartySelectorOption | null) => void;
};

type MultiProps = CommonProps & {
  value: PartySelectorOption[];
  onChange: (parties: PartySelectorOption[]) => void;
};

// Invitations and connections are open to every account, so the server matches
// them on the public name only; a sign-in name is still searchable for mentions.
const searchesSignInNames = (context: PartySelectorContext) => context === 'interaction_mention';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';

function commitSelection<T>({
  context,
  mode,
  action,
  onChange,
  value,
}: {
  context: PartySelectorContext;
  mode: 'single' | 'multiple';
  action: PartySelectorSelectionAction;
  onChange: (value: T) => void;
  value: T;
}) {
  const analytics = getAnalyticsClient();
  try {
    onChange(value);
    recordPartySelectorSelection(analytics, { context, mode, action });
  } catch (error) {
    recordPartySelectorSelectionFailure(analytics, { context, mode });
    throw error;
  }
}

function usePartySearch(excludedPartyIds: number[], context: PartySelectorContext, scopeId?: string, initialQuery = '') {
  const [text, setText] = useState(initialQuery);
  useEffect(() => setText(initialQuery), [initialQuery]);
  const normalizedText = text.trim();
  const deferred = useDebouncedValue(normalizedText, 300);
  const activeQuery = deferred === normalizedText ? deferred : '';
  const { partyId, roles = [], modules = [] } = useAuth();
  const exclusionKey = useMemo(() => [...new Set(excludedPartyIds)].sort((a, b) => a - b).join(','), [excludedPartyIds]);
  const cacheScope = useMemo(
    () => [partyId ?? 'anonymous', ...roles, ...modules].join(':'),
    [modules, partyId, roles],
  );
  const analytics = getAnalyticsClient();
  const query = useInfiniteQuery({
    queryKey: ['party-selector', cacheScope, context, scopeId, activeQuery, exclusionKey],
    queryFn: ({ pageParam, signal }) => observePartySelectorSearch({
      analytics,
      context,
      pageKind: pageParam == null ? 'initial' : 'load_more',
      request: () => searchPartiesForSelector(activeQuery, {
        context,
        scopeId,
        excludedPartyIds,
        cursor: pageParam,
        signal,
      }),
    }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: activeQuery.length >= 2,
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    retry: false,
  });
  const options = useMemo(() => {
    const byId = new Map<number, PartySelectorOption>();
    query.data?.pages.forEach((page) => page.items.forEach((option) => byId.set(option.partyId, option)));
    return Array.from(byId.values());
  }, [query.data?.pages]);

  return {
    context,
    text,
    setText,
    normalizedText,
    activeQuery,
    options,
    query,
    waitingForDebounce: normalizedText.length >= 2 && activeQuery.length < 2,
    searchFailed: query.isError || query.isFetchNextPageError,
  };
}

type ResultsProps = {
  label: string;
  search: ReturnType<typeof usePartySearch>;
  onSelect: (party: PartySelectorOption) => void;
};

function PartySearchResults({ label, search, onSelect }: ResultsProps) {
  const { activeQuery, normalizedText, options, query, searchFailed, setText, text, waitingForDebounce } = search;
  const loading = waitingForDebounce || (query.isFetching && !query.isFetchingNextPage);
  const { colors } = useAppTheme();
  const english = useEnglish();

  return <View>
    <Text style={[styles.label, { color: colors.textPrimary }]}>{label}</Text>
    <TextInput
      value={text}
      onChangeText={setText}
      placeholder={searchesSignInNames(search.context) ? (english ? 'Name or @username' : 'Nombre o @username') : (english ? 'Name' : 'Nombre')}
      placeholderTextColor={colors.textSecondary}
      accessibilityLabel={label}
      autoCapitalize="none"
      style={[styles.input, { borderColor: colors.border, backgroundColor: colors.surfaceRaised, color: colors.textPrimary }]}
    />
    {normalizedText.length > 0 && normalizedText.length < 2 ? <Text style={[styles.help, { color: colors.textSecondary }]}>{english ? 'Type at least two characters.' : 'Escribe al menos dos caracteres.'}</Text> : null}
    {loading ? <ActivityIndicator style={styles.loading} color={colors.actionPrimary} accessibilityLabel={english ? 'Searching people' : 'Buscando personas'} /> : null}
    <Text style={styles.screenReaderStatus} accessibilityLiveRegion="polite">
      {loading
        ? (english ? 'Searching people.' : 'Buscando personas.')
        : english ? `${options.length} results available.` : `${options.length} resultados disponibles.`}
    </Text>
    {searchFailed ? <Pressable onPress={() => { void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch()); }} accessibilityRole="button" accessibilityLabel={english ? 'Retry search' : 'Reintentar búsqueda'}><Text style={[styles.error, { color: colors.danger }]}>{english ? 'We couldn’t search. Tap to retry.' : 'No pudimos buscar. Toca para reintentar.'}</Text></Pressable> : null}
    {activeQuery.length >= 2 && !query.isFetching && !searchFailed && options.length === 0 ? <Text style={[styles.help, { color: colors.textSecondary }]}>{english ? 'No matches found.' : 'No encontramos coincidencias.'}</Text> : null}
    {options.map((option) => <Pressable key={option.partyId} style={[styles.option, { borderColor: colors.borderSubtle }]} onPress={() => { onSelect(option); setText(''); }} accessibilityRole="button" accessibilityLabel={english ? `Select ${option.displayName}` : `Seleccionar ${option.displayName}`}>
      <Avatar option={option} context={search.context} />
      <View style={styles.optionText}><Text style={[styles.name, { color: colors.textPrimary }]}>{option.displayName}</Text><Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>{[option.username ? `@${option.username}` : null, option.secondaryLabel].filter(Boolean).join(' · ')}</Text></View>
    </Pressable>)}
    {query.hasNextPage ? <Pressable style={styles.more} onPress={() => { void query.fetchNextPage(); }} disabled={query.isFetchingNextPage} accessibilityRole="button" accessibilityLabel={english ? 'See more results' : 'Ver más resultados'}>
      {query.isFetchingNextPage ? <ActivityIndicator color={colors.actionPrimary} /> : <Text style={[styles.moreText, { color: colors.actionPrimary }]}>{english ? 'See more results' : 'Ver más resultados'}</Text>}
    </Pressable> : null}
  </View>;
}

/** A mobile relationship picker. Free text is never treated as a Party ID. */
export function PartySelector({ value, onChange, excludedPartyIds = [], label, context = 'event_invitation', scopeId, initialQuery }: Props) {
  const search = usePartySearch(excludedPartyIds, context, scopeId, initialQuery);
  const { colors } = useAppTheme();
  const english = useEnglish();

  if (value) {
    return <View style={[styles.selected, { borderColor: colors.actionPrimary, backgroundColor: colors.selected }]} accessibilityLabel={english ? `Selected: ${value.displayName}` : `Seleccionado: ${value.displayName}`}>
      <Avatar option={value} context={context} />
      <View style={styles.selectedIdentity}>
        <Text style={[styles.selectedName, { color: colors.textPrimary }]} numberOfLines={1}>{value.displayName}</Text>
        {value.username ? <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>@{value.username}</Text> : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={english ? `Remove ${value.displayName}` : `Quitar a ${value.displayName}`}
        onPress={() => commitSelection({ context, mode: 'single', action: 'removed', onChange, value: null })}
      >
        <Text style={[styles.remove, { color: colors.actionPrimary }]}>{english ? 'Remove' : 'Quitar'}</Text>
      </Pressable>
    </View>;
  }

  return (
    <PartySearchResults
      label={label ?? (english ? 'Find a person' : 'Buscar persona')}
      search={search}
      onSelect={(party) => commitSelection({
        context, mode: 'single', action: 'selected', onChange, value: party,
      })}
    />
  );
}

/** Multiple picker that keeps existing selections and prevents duplicate IDs. */
export function PartyMultiSelector({ value, onChange, excludedPartyIds = [], label, context = 'event_invitation', scopeId }: MultiProps) {
  const english = useEnglish();
  const selectedIds = useMemo(() => value.map((party) => party.partyId), [value]);
  const effectiveExclusions = useMemo(
    () => [...new Set([...excludedPartyIds, ...selectedIds])],
    [excludedPartyIds, selectedIds],
  );
  const search = usePartySearch(effectiveExclusions, context, scopeId);
  const { colors } = useAppTheme();

  return <View>
    {value.map((party) => <View key={party.partyId} style={[styles.selected, { borderColor: colors.actionPrimary, backgroundColor: colors.selected }]} accessibilityLabel={english ? `Selected: ${party.displayName}` : `Seleccionado: ${party.displayName}`}>
      <Avatar option={party} context={context} />
      <View style={styles.selectedIdentity}>
        <Text style={[styles.selectedName, { color: colors.textPrimary }]} numberOfLines={1}>{party.displayName}</Text>
        {party.username ? <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>@{party.username}</Text> : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={english ? `Remove ${party.displayName}` : `Quitar a ${party.displayName}`}
        onPress={() => commitSelection({
          context,
          mode: 'multiple',
          action: 'removed',
          onChange,
          value: value.filter((selected) => selected.partyId !== party.partyId),
        })}
      >
        <Text style={[styles.remove, { color: colors.actionPrimary }]}>{english ? 'Remove' : 'Quitar'}</Text>
      </Pressable>
    </View>)}
    <PartySearchResults
      label={label ?? (english ? 'Find people' : 'Buscar personas')}
      search={search}
      onSelect={(party) => {
        if (value.some((selected) => selected.partyId === party.partyId)) {
          recordPartySelectorSelection(getAnalyticsClient(), {
            context, mode: 'multiple', action: 'duplicate_rejected',
          });
          return;
        }
        commitSelection({
          context, mode: 'multiple', action: 'selected', onChange, value: [...value, party],
        });
      }}
    />
  </View>;
}

function Avatar({ option, context }: { option: PartySelectorOption; context: PartySelectorContext }) {
  const [failed, setFailed] = useState(false);
  const { colors } = useAppTheme();
  useEffect(() => setFailed(false), [option.avatarUrl]);
  return option.avatarUrl && !failed
    ? <Image
        source={{ uri: option.avatarUrl }}
        style={[styles.avatar, { backgroundColor: colors.surfaceMuted }]}
        onError={() => {
          setFailed(true);
          recordPartySelectorAvatarFailure(getAnalyticsClient(), { context, partyType: option.partyType });
        }}
        accessibilityIgnoresInvertColors
      />
    : <View style={[styles.avatarFallback, { backgroundColor: colors.selected }]}><Text style={[styles.avatarText, { color: colors.actionPrimary }]}>{initials(option.displayName)}</Text></View>;
}

const styles = StyleSheet.create({
  label: { fontSize: 14, fontWeight: '600', marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  help: { marginTop: 6, fontSize: 13 }, error: { marginTop: 6, fontSize: 13 }, loading: { marginTop: 8 },
  screenReaderStatus: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  more: { alignItems: 'center', paddingVertical: 12 }, moreText: { fontWeight: '600' },
  optionText: { flex: 1, minWidth: 0 }, name: { fontWeight: '600' }, meta: { fontSize: 13, marginTop: 2 },
  avatar: { width: 36, height: 36, borderRadius: 18 }, avatarFallback: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }, avatarText: { fontWeight: '700' },
  selected: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 10, padding: 8, marginBottom: 6 }, selectedIdentity: { flex: 1, minWidth: 0 }, selectedName: { fontWeight: '600' }, remove: { fontWeight: '600' },
});
