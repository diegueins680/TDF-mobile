import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { type Href, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAnalytics } from '../../src/analytics/AnalyticsProvider';
import {
  evaluateFeatureAccess,
  featureLabel,
  resolveMobileDestination,
  searchFeatures,
  type FeatureAccessDecision,
  type FeatureAction,
  type MobileFeature,
} from '../../src/features/featureRegistry';
import { mobileFeatureGroups, mobileFeatureRegistry } from '../../src/features/generatedFeatureRegistry';
import { useAuth } from '../../src/providers/AuthProvider';
import { useUserSettings } from '../../src/providers/UserSettingsProvider';
import { useAppTheme } from '../../src/theme/ThemeProvider';
import {
  listNavigationPreferences,
  recordFeatureVisit,
  updateNavigationPreference,
  type NavigationPreference,
} from '../../src/api/navigationPreferences';

type MaterialIconName = keyof typeof MaterialCommunityIcons.glyphMap;

const ICONS: Record<string, MaterialIconName> = {
  home: 'home-outline',
  people: 'account-group-outline',
  person: 'account-outline',
  badge: 'card-account-details-outline',
  instagram: 'instagram',
  inbox: 'inbox-outline',
  event: 'calendar-star',
  calendar: 'calendar-month-outline',
  inventory: 'package-variant-closed',
  ddex: 'file-xml-box',
  help: 'help-circle-outline',
  settings: 'cog-outline',
  lock: 'lock-outline',
};

const groupLabel = (groupId: string | null, locale: string): string => {
  const group = mobileFeatureGroups.find((entry) => entry.id === groupId);
  if (!group) return locale.startsWith('en') ? 'Other' : 'Otros';
  return locale.startsWith('en') ? group.labelEn : group.labelEs;
};

type FeatureSection = { title: string; data: FeatureAccessDecision[] };


// The registry fills features that have no description of their own with a
// placeholder sentence; repeating it on every row says nothing.
const PLACEHOLDER_FEATURE_DESCRIPTIONS = new Set(['Función de la plataforma TDF.', 'TDF platform feature.']);

function featureDescription(feature: { description: { es: string; en: string } }, locale: string): string | undefined {
  const text = feature.description[locale.startsWith('en') ? 'en' : 'es']?.trim();
  return text && !PLACEHOLDER_FEATURE_DESCRIPTIONS.has(text) ? text : undefined;
}

export default function FeatureExplorerScreen() {
  const router = useRouter();
  const analytics = useAnalytics();
  const { token, roles, modules, featureFlags, loading } = useAuth();
  // Only accounts with at least one quick-create action they may start see the entry.
  const canCreate = useMemo(() => mobileFeatureRegistry.some((feature) => feature.quickCreate
    && evaluateFeatureAccess(feature, { authenticated: Boolean(token), roles, modules, featureFlags },
      feature.quickCreate.action as FeatureAction).state === 'allowed'), [featureFlags, modules, roles, token]);
  const { locale } = useUserSettings();
  const { colors } = useAppTheme();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [showLocked, setShowLocked] = useState(false);
  const preferencesQuery = useQuery({
    queryKey: ['navigation-preferences'],
    queryFn: listNavigationPreferences,
    enabled: Boolean(token),
    staleTime: 30_000,
  });
  const preferenceMap = useMemo(
    () => new Map((preferencesQuery.data ?? []).map((preference) => [preference.featureId, preference])),
    [preferencesQuery.data],
  );
  const updatePreference = useMutation({
    mutationFn: ({ featureId, favorite, pinned, pinOrder }: NavigationPreference) =>
      updateNavigationPreference(featureId, { favorite, pinned, pinOrder }),
    onSuccess: (preference) => queryClient.setQueryData<NavigationPreference[]>(['navigation-preferences'], (current = []) => [
      preference,
      ...current.filter((entry) => entry.featureId !== preference.featureId),
    ]),
  });
  const recordVisit = useMutation({
    mutationFn: recordFeatureVisit,
    onSuccess: (preference) => queryClient.setQueryData<NavigationPreference[]>(['navigation-preferences'], (current = []) => [
      preference,
      ...current.filter((entry) => entry.featureId !== preference.featureId),
    ]),
  });

  const decisions = useMemo(() => {
    const candidates = searchFeatures(query, mobileFeatureRegistry).filter((feature) =>
      (feature.globalMenu || feature.id === 'social.vcard') && resolveMobileDestination(feature) !== null,
    );
    return candidates.flatMap((feature) => {
      const decision = evaluateFeatureAccess(feature, {
        authenticated: Boolean(token),
        roles,
        modules,
        featureFlags,
      }, 'discover');
      return decision.state === 'concealed' ? [] : [decision];
    });
  }, [featureFlags, modules, query, roles, token]);

  // Locked rows outnumber usable ones for most accounts. They stay reachable
  // (search, or the disclosure under the list) without padding the default menu.
  const lockedCount = useMemo(() => decisions.filter((decision) => decision.state === 'locked').length, [decisions]);
  const lockedFolded = query.trim().length === 0 && !showLocked && lockedCount > 0;
  const visibleDecisions = useMemo(
    () => lockedFolded ? decisions.filter((decision) => decision.state !== 'locked') : decisions,
    [decisions, lockedFolded],
  );

  const sections = useMemo<FeatureSection[]>(() => {
    const byGroup = new Map<string, FeatureAccessDecision[]>();
    visibleDecisions.forEach((decision) => {
      const key = decision.feature.navigationGroup ?? 'other';
      byGroup.set(key, [...(byGroup.get(key) ?? []), decision]);
    });
    return mobileFeatureGroups.flatMap((group) => {
      const data = (byGroup.get(group.id) ?? []).sort((left, right) => {
        const leftPreference = preferenceMap.get(left.feature.id);
        const rightPreference = preferenceMap.get(right.feature.id);
        const rank = (preference: NavigationPreference | undefined) => preference?.pinned ? 3 : preference?.favorite ? 2 : preference?.lastVisitedAt ? 1 : 0;
        return rank(rightPreference) - rank(leftPreference)
          || (leftPreference?.pinOrder ?? 0) - (rightPreference?.pinOrder ?? 0)
          || (rightPreference?.lastVisitedAt ?? '').localeCompare(leftPreference?.lastVisitedAt ?? '');
      });
      return data.length > 0 ? [{ title: groupLabel(group.id, locale), data }] : [];
    });
  }, [visibleDecisions, locale, preferenceMap]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length >= 3 && decisions.length === 0) {
      analytics.capture('feature_search_no_results', {
        platform: 'mobile',
        locale: locale.startsWith('en') ? 'en' : 'es',
        query_length: trimmed.length,
      });
    }
  }, [analytics, decisions.length, locale, query]);

  const openDecision = async (decision: FeatureAccessDecision) => {
    const feature = decision.feature;
    if (decision.state === 'locked') {
      analytics.capture('locked_feature_selected', { feature_id: feature.id, action: 'view', platform: 'mobile' });
      router.push({ pathname: '/access-requests/new', params: { feature: feature.id, action: 'view' } } as Href);
      return;
    }

    const destination = resolveMobileDestination(feature);
    if (!destination) {
      analytics.capture('feature_destination_unresolved', { feature_id: feature.id, platform: 'mobile' });
      return;
    }
    analytics.capture('feature_navigation_selected', {
      feature_id: feature.id,
      platform: 'mobile',
      destination_kind: destination.kind,
    });
    recordVisit.mutate(feature.id);
    if (destination.kind === 'web') {
      await Linking.openURL(destination.value);
    } else {
      router.push(destination.value as Href);
    }
  };

  const togglePreference = (feature: MobileFeature, kind: 'favorite' | 'pinned') => {
    const current = preferenceMap.get(feature.id);
    const pinned = (preferencesQuery.data ?? []).filter((preference) => preference.pinned);
    const next: NavigationPreference = {
      featureId: feature.id,
      favorite: kind === 'favorite' ? !current?.favorite : Boolean(current?.favorite),
      pinned: kind === 'pinned' ? !current?.pinned : Boolean(current?.pinned),
      pinOrder: kind === 'pinned' && !current?.pinned
        ? Math.max(-1, ...pinned.map((preference) => preference.pinOrder ?? 0)) + 1
        : current?.pinned ? current.pinOrder ?? 0 : null,
      lastVisitedAt: current?.lastVisitedAt ?? null,
      useCount: current?.useCount ?? 0,
      updatedAt: current?.updatedAt ?? '',
    };
    if (!next.pinned) next.pinOrder = null;
    updatePreference.mutate(next);
    analytics.capture(kind === 'favorite' ? 'feature_favorite_changed' : 'feature_pin_changed', {
      feature_id: feature.id,
      enabled: kind === 'favorite' ? next.favorite : next.pinned,
      platform: 'mobile',
    });
  };

  if (loading) {
    return <ActivityIndicator style={styles.loader} color={colors.actionPrimary} accessibilityLabel={locale.startsWith('en') ? 'Loading features' : 'Cargando funciones'} />;
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.container, { backgroundColor: colors.canvas }]}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
          {locale.startsWith('en') ? 'Explore' : 'Explorar'}
        </Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {locale.startsWith('en')
            ? 'Everything your account can use.'
            : 'Todo lo que tu cuenta puede usar.'}
        </Text>
        <TextInput
          accessibilityLabel={locale.startsWith('en') ? 'Search features' : 'Buscar funciones'}
          clearButtonMode="while-editing"
          onChangeText={setQuery}
          placeholder={locale.startsWith('en') ? 'Search in English or Spanish' : 'Buscar en español o inglés'}
          placeholderTextColor={colors.textSecondary}
          returnKeyType="search"
          style={[styles.search, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.surface }]}
          value={query}
        />
        {canCreate ? (
          <TouchableOpacity
            testID="exploreCreateEntry"
            accessibilityRole="button"
            onPress={() => router.push('/(tabs)/create' as Href)}
            style={[styles.createEntry, { borderColor: colors.actionPrimary, backgroundColor: colors.surface }]}
          >
            <MaterialCommunityIcons name="plus-circle-outline" size={22} color={colors.actionPrimary} />
            <Text style={[styles.createEntryText, { color: colors.actionPrimary }]}>
              {locale.startsWith('en') ? 'Create something new' : 'Crear algo nuevo'}
            </Text>
          </TouchableOpacity>
        ) : null}
        <Text accessibilityLiveRegion="polite" style={styles.srSummary}>
          {visibleDecisions.length} {locale.startsWith('en') ? 'feature results' : 'resultados de funciones'}
        </Text>
      </View>
      <SectionList
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        sections={sections}
        keyExtractor={(item) => item.feature.id}
        renderSectionHeader={({ section }) => (
          <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textSecondary, backgroundColor: colors.canvas }]}>
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => {
          const feature = item.feature;
          const locked = item.state === 'locked';
          const preference = preferenceMap.get(feature.id);
          return (
            <View style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <TouchableOpacity
                accessibilityLabel={`${featureLabel(feature, locale)}${locked ? (locale.startsWith('en') ? ', locked' : ', bloqueada') : ''}`}
                accessibilityHint={locked
                  ? (locale.startsWith('en') ? 'Opens an access request without showing protected data' : 'Abre una solicitud de acceso sin mostrar datos protegidos')
                  : featureDescription(feature, locale)}
                accessibilityRole="button"
                onPress={() => void openDecision(item)}
                style={styles.rowMain}
              >
                <MaterialCommunityIcons name={ICONS[feature.icon] ?? 'apps'} size={24} color={locked ? colors.textSecondary : colors.actionPrimary} />
                <View style={styles.rowText}>
                  <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{featureLabel(feature, locale)}</Text>
                  {locked || featureDescription(feature, locale) ? (
                    <Text numberOfLines={2} style={[styles.rowDescription, { color: colors.textSecondary }]}>
                      {locked ? (locale.startsWith('en') ? 'Needs access · Tap to request it' : 'Requiere acceso · Toca para solicitarlo') : featureDescription(feature, locale)}
                    </Text>
                  ) : null}
                </View>
                <MaterialCommunityIcons name={locked ? 'lock-outline' : 'chevron-right'} size={22} color={colors.textSecondary} />
              </TouchableOpacity>
              {!locked && feature.favoriteEligible ? (
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${preference?.favorite ? (locale.startsWith('en') ? 'Remove favorite' : 'Quitar favorito') : (locale.startsWith('en') ? 'Favorite' : 'Favorito')} ${featureLabel(feature, locale)}`} onPress={() => togglePreference(feature, 'favorite')} style={styles.preferenceButton}>
                  <MaterialCommunityIcons name={preference?.favorite ? 'star' : 'star-outline'} size={22} color={colors.actionPrimary} />
                </TouchableOpacity>
              ) : null}
              {!locked && feature.pinEligible ? (
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${preference?.pinned ? (locale.startsWith('en') ? 'Unpin' : 'Desfijar') : (locale.startsWith('en') ? 'Pin' : 'Fijar')} ${featureLabel(feature, locale)}`} onPress={() => togglePreference(feature, 'pinned')} style={styles.preferenceButton}>
                  <MaterialCommunityIcons name={preference?.pinned ? 'pin' : 'pin-outline'} size={22} color={colors.actionPrimary} />
                </TouchableOpacity>
              ) : null}
            </View>
          );
        }}
        ListFooterComponent={lockedFolded ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityHint={locale.startsWith('en') ? 'Shows features you can request access to' : 'Muestra las funciones para las que puedes pedir acceso'}
            onPress={() => {
              setShowLocked(true);
              analytics.capture('locked_features_revealed', { platform: 'mobile', locked_count: lockedCount });
            }}
            style={[styles.lockedToggle, { borderColor: colors.border }]}
          >
            <MaterialCommunityIcons name="lock-outline" size={20} color={colors.textSecondary} />
            <Text style={[styles.lockedToggleText, { color: colors.textSecondary }]}>
              {locale.startsWith('en')
                ? `Show ${lockedCount} more that need access`
                : `Ver ${lockedCount} más que requieren acceso`}
            </Text>
          </TouchableOpacity>
        ) : null}
        ListEmptyComponent={lockedFolded ? null : (
          <Text accessibilityLiveRegion="polite" style={[styles.empty, { color: colors.textSecondary }]}>
            {locale.startsWith('en') ? 'Nothing matches that search.' : 'Nada coincide con esa búsqueda.'}
          </Text>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loader: { flex: 1 },
  heading: { paddingHorizontal: 18, paddingTop: 18, gap: 8 },
  createEntry: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderWidth: 1, borderRadius: 12 },
  createEntryText: { fontSize: 15, fontWeight: '700' },
  title: { fontSize: 28, fontWeight: '800' },
  subtitle: { fontSize: 14, lineHeight: 20 },
  search: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 16, marginTop: 4 },
  srSummary: { width: 1, height: 1, opacity: 0 },
  listContent: { paddingHorizontal: 18, paddingBottom: 32 },
  sectionTitle: { paddingTop: 18, paddingBottom: 7, fontSize: 13, fontWeight: '800', textTransform: 'uppercase' },
  row: { minHeight: 64, borderWidth: 1, borderRadius: 12, marginBottom: 8, flexDirection: 'row', alignItems: 'center' },
  rowMain: { flex: 1, minHeight: 64, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  preferenceButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontSize: 16, fontWeight: '700' },
  rowDescription: { fontSize: 13, lineHeight: 18 },
  lockedToggle: { minHeight: 48, marginTop: 12, borderWidth: 1, borderRadius: 12, borderStyle: 'dashed', paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  lockedToggleText: { fontSize: 15, fontWeight: '600' },
  empty: { paddingVertical: 40, textAlign: 'center', fontSize: 15 },
});
