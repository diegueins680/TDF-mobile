import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Directory,
  type DirectoryEntityType,
  type DirectorySearchItem,
} from '../../src/api/directory';
import { useAnalytics } from '../../src/analytics/AnalyticsProvider';
import { shareDirectoryEntry } from '../../src/lib/directorySharing';
import { useDebouncedValue } from '../../src/hooks/useDebouncedValue';
import { useAuth } from '../../src/providers/AuthProvider';
import { useUserSettings } from '../../src/providers/UserSettingsProvider';
import { formatEventMoment } from '../../src/lib/time';
import { directoryKindLabel, directoryResultCountLabel } from '../../src/lib/directoryLabels';
import { describeApiError } from '../../src/api/client';
import { useToast } from '../../src/hooks/useToast';
import { Toast } from '../../src/components/Toast';
import { useAppTheme } from '../../src/theme/ThemeProvider';
import { onboardingLanguage } from '../../src/localization/onboardingCopy';
import { DirectoryPreviewImage } from '../../src/components/DirectoryPreviewImage';
import { TaxonomyFilterBar } from '../../src/features/taxonomyFilters/TaxonomyFilterBar';
import {
  resolveTaxonomyLanguage,
  taxonomyName,
  taxonomySelectionKey,
  type TaxonomyRouteParams,
} from '../../src/features/taxonomyFilters/taxonomyFilterModel';
import { useSharedCityDefault } from '../../src/features/taxonomyFilters/useSharedCityDefault';
import { useSurfaceTaxonomyFilters, useTaxonomyFilterOptions } from '../../src/features/taxonomyFilters/useTaxonomyFilters';

type ViewMode = 'list' | 'grid' | 'map';
type EntityFilter = 'all' | DirectoryEntityType;


const DIRECTORY_COPY = {
  es: {
    entityAll: 'Todo', entityProfiles: 'Perfiles', entityClassifieds: 'Anuncios', entityEvents: 'Eventos', entityVenues: 'Venues',
    modeList: 'Lista', modeGrid: 'Cuadrícula', modeMap: 'Mapa',
    locationDeniedTitle: 'Ubicación no compartida',
    locationDeniedBody: 'Puedes seguir buscando por la ciudad elegida.',
    locationFailedTitle: 'No pudimos obtener tu ubicación',
    locationFailedBody: 'Revisa que la ubicación del teléfono esté activada e inténtalo de nuevo. Puedes seguir buscando por ciudad.',
    savedSearchName: (city?: string) => `Oportunidades en ${city ?? 'mi ciudad'}`,
    savedSearchToast: 'Búsqueda guardada. Te avisaremos una sola vez por cada coincidencia nueva.',
    saveSearchFailed: 'No pudimos guardar la búsqueda',
    tryAgain: 'Inténtalo de nuevo.',
    title: 'Encuentra tu próxima conexión musical',
    subtitle: 'Músicos, equipos, venues, eventos y oportunidades cerca de ti.',
    searchLabel: 'Buscar en el directorio musical',
    searchPlaceholder: 'Bajista, productor, estudio, concierto…',
    moreFilters: 'Más filtros',
    moreFiltersActiveLabel: (count: number) => `Más filtros, ${count} activos`,
    moreFiltersActive: (count: number) => `Más filtros (${count})`,
    manage: 'Mis perfiles y anuncios',
    locationActive: 'Ubicación activa',
    useLocation: 'Usar mi ubicación',
    removeLocation: 'Quitar',
    profession: 'Profesión', service: 'Servicio', instrument: 'Instrumento',
    remote: 'Remoto', available: 'Disponible',
    resultsView: 'Vista de resultados',
    sponsored: 'Patrocinado — separado del ranking orgánico',
    results: 'Resultados',
    saveSearchHint: 'Te avisamos cuando haya coincidencias nuevas',
    saveSearch: 'Guardar búsqueda',
    searching: 'Buscando',
    all: 'Todos',
    locationNotGiven: 'ubicación no indicada',
    eventDate: (date: string) => `Fecha del evento: ${date}`,
    locationNotGivenTitle: 'Ubicación no indicada',
    remoteAvailable: 'Disponible en remoto',
    viewProfile: 'Ver perfil',
    travels: 'Viaja',
    share: 'Compartir',
    mapLabel: 'Vista de mapa con ubicaciones aproximadas',
    mapTitle: 'Mapa abierto de OpenStreetMap',
    mapPrivacy: 'Solo se usan centroides de ciudad o ubicaciones comerciales autorizadas; nunca coordenadas residenciales exactas.',
    mapOpen: 'Abrir ubicación aproximada en OSM',
    mapEmpty: 'No hay resultados con ubicación pública aproximada. Prueba otra ciudad o resultados remotos.',
    errorTitle: 'No pudimos cargar los resultados',
    errorBody: 'Comprueba tu conexión e inténtalo de nuevo.',
    retrying: 'Reintentando…',
    retry: 'Reintentar',
    emptyTitle: 'No encontramos coincidencias',
    emptyWithQuery: 'Prueba un sinónimo, otra ciudad o activa resultados remotos.',
    emptyWithoutQuery: 'Amplía el radio o explora otra categoría.',
    dateLocale: 'es-EC',
  },
  en: {
    entityAll: 'All', entityProfiles: 'Profiles', entityClassifieds: 'Listings', entityEvents: 'Events', entityVenues: 'Venues',
    modeList: 'List', modeGrid: 'Grid', modeMap: 'Map',
    locationDeniedTitle: 'Location not shared',
    locationDeniedBody: 'You can keep searching by the city you chose.',
    locationFailedTitle: 'We couldn’t get your location',
    locationFailedBody: 'Check that location is turned on for your phone and try again. You can keep searching by city.',
    savedSearchName: (city?: string) => `Opportunities in ${city ?? 'my city'}`,
    savedSearchToast: 'Search saved. We’ll let you know once for each new match.',
    saveSearchFailed: 'We couldn’t save the search',
    tryAgain: 'Please try again.',
    title: 'Find your next music connection',
    subtitle: 'Musicians, gear, venues, events and opportunities near you.',
    searchLabel: 'Search the music directory',
    searchPlaceholder: 'Bassist, producer, studio, concert…',
    moreFilters: 'More filters',
    moreFiltersActiveLabel: (count: number) => `More filters, ${count} active`,
    moreFiltersActive: (count: number) => `More filters (${count})`,
    manage: 'My profiles and listings',
    locationActive: 'Location on',
    useLocation: 'Use my location',
    removeLocation: 'Remove',
    profession: 'Profession', service: 'Service', instrument: 'Instrument',
    remote: 'Remote', available: 'Available',
    resultsView: 'Results view',
    sponsored: 'Sponsored — separate from the organic ranking',
    results: 'Results',
    saveSearchHint: 'We’ll let you know when there are new matches',
    saveSearch: 'Save search',
    searching: 'Searching',
    all: 'All',
    locationNotGiven: 'location not given',
    eventDate: (date: string) => `Event date: ${date}`,
    locationNotGivenTitle: 'Location not given',
    remoteAvailable: 'Available remotely',
    viewProfile: 'View profile',
    travels: 'Travels',
    share: 'Share',
    mapLabel: 'Map view with approximate locations',
    mapTitle: 'OpenStreetMap open map',
    mapPrivacy: 'Only city centers or approved business locations are used; never exact home coordinates.',
    mapOpen: 'Open approximate location in OSM',
    mapEmpty: 'No results have an approximate public location. Try another city or remote results.',
    errorTitle: 'We couldn’t load the results',
    errorBody: 'Check your connection and try again.',
    retrying: 'Retrying…',
    retry: 'Retry',
    emptyTitle: 'No matches found',
    emptyWithQuery: 'Try a synonym, another city or turn on remote results.',
    emptyWithoutQuery: 'Widen the radius or explore another category.',
    dateLocale: 'en-US',
  },
};

type DirectoryCopy = (typeof DIRECTORY_COPY)['es'];

function useDirectoryCopy(): DirectoryCopy {
  const { locale } = useUserSettings();
  return DIRECTORY_COPY[onboardingLanguage(locale ?? 'es')];
}

const entityOptions = (copy: DirectoryCopy): ReadonlyArray<{ id: EntityFilter; label: string }> => [
  { id: 'all', label: copy.entityAll },
  { id: 'profile', label: copy.entityProfiles },
  { id: 'classified', label: copy.entityClassifieds },
  { id: 'event', label: copy.entityEvents },
  { id: 'venue', label: copy.entityVenues },
];

const modeOptions = (copy: DirectoryCopy): ReadonlyArray<{ id: ViewMode; label: string }> => [
  { id: 'list', label: copy.modeList },
  { id: 'grid', label: copy.modeGrid },
  { id: 'map', label: copy.modeMap },
];

const directoryTarget = (item: DirectorySearchItem) => {
  // Listings derived from an artist profile open that canonical profile.
  if (item.sourceProfile) return { kind: 'profile' as const, identifier: item.sourceProfile.slug };
  const identifier = item.type === 'profile' || item.type === 'classified' ? item.slug : item.id;
  return { kind: item.type, identifier, canonicalPath: item.canonicalPath };
};

export default function DirectoryScreen() {
  const router = useRouter();
  const analytics = useAnalytics();
  const { token } = useAuth();
  const { locale } = useUserSettings();
  const toast = useToast();
  const showToast = toast.show;
  const language = resolveTaxonomyLanguage(locale);
  const copy = useDirectoryCopy();
  const { colors } = useAppTheme();
  const routeParams = useLocalSearchParams() as TaxonomyRouteParams;
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 300);
  const [entityType, setEntityType] = useState<EntityFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [location, setLocation] = useState<{ latitude: number; longitude: number }>();
  const [radiusKm, setRadiusKm] = useState(25);
  const [professionId, setProfessionId] = useState<string>();
  const [serviceId, setServiceId] = useState<string>();
  const [instrumentId, setInstrumentId] = useState<string>();
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [availableOnly, setAvailableOnly] = useState(false);

  const taxonomies = useQuery({
    queryKey: ['directory-taxonomies', locale],
    queryFn: () => Directory.taxonomies(locale.startsWith('en') ? 'en' : 'es'),
    staleTime: 30 * 60 * 1000,
  });

  // TAX-FILTER-001: country, region, city and genre come from the shared
  // filter set (or this section's own override, e.g. from a deep link).
  const taxonomyOptions = useTaxonomyFilterOptions();
  useSharedCityDefault(taxonomyOptions.data);
  const taxonomyFilters = useSurfaceTaxonomyFilters({ routeParams });
  const taxonomySelection = taxonomyFilters.selection;
  const cityIds = taxonomySelection.cityIds;
  const firstCityId = cityIds[0];

  const search = useInfiniteQuery({
    queryKey: [
      'directory-search', debouncedQuery, entityType, taxonomySelectionKey(taxonomySelection),
      location?.latitude, location?.longitude, radiusKm, professionId, serviceId,
      instrumentId, remoteOnly, availableOnly,
    ],
    enabled: taxonomyFilters.ready,
    // Keep the current results (and the open filter sheet) while new filters load.
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) => Directory.search({
      q: debouncedQuery.trim() || undefined,
      entityType: entityType === 'all' ? undefined : entityType,
      countryIds: taxonomySelection.countryIds,
      regionIds: taxonomySelection.regionIds,
      cityIds: taxonomySelection.cityIds,
      genreIds: taxonomySelection.genreIds,
      latitude: location?.latitude,
      longitude: location?.longitude,
      radiusKm: location ? radiusKm : undefined,
      professionId,
      serviceId,
      instrumentId,
      remote: remoteOnly || undefined,
      available: availableOnly || undefined,
      cursor: pageParam,
      limit: 20,
    }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const items = useMemo(() => search.data?.pages.flatMap((page) => page.items) ?? [], [search.data]);
  const sponsored = search.data?.pages[0]?.sponsoredItems ?? [];
  const firstCity = taxonomyOptions.data?.cities.find((city) => city.id === firstCityId);
  const selectedCityName = firstCity ? taxonomyName(firstCity, language) : undefined;

  useEffect(() => {
    if (!search.isFetched || items.length || !debouncedQuery.trim()) return;
    analytics.capture('directory_search_no_results', {
      platform: 'mobile',
      query_length: debouncedQuery.trim().length,
      entity_type: entityType,
      city_id: firstCityId,
    });
  }, [analytics, firstCityId, debouncedQuery, entityType, items.length, search.isFetched]);

  const requestLocation = useCallback(async () => {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== Location.PermissionStatus.GRANTED) {
        Alert.alert(copy.locationDeniedTitle, copy.locationDeniedBody);
        return;
      }
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setLocation({ latitude: current.coords.latitude, longitude: current.coords.longitude });
      analytics.capture('directory_location_consent_granted', { platform: 'mobile' });
    } catch {
      // Location services off, no GPS fix or a timeout: searching by city still works.
      Alert.alert(copy.locationFailedTitle, copy.locationFailedBody);
    }
  }, [analytics, copy]);

  const saveSearch = useCallback(async () => {
    if (!token?.trim()) {
      router.push({ pathname: '/auth', params: { returnTo: '/(tabs)/directory' } });
      return;
    }
    try {
      await Directory.saveSearch({
        name: debouncedQuery.trim() || copy.savedSearchName(selectedCityName),
        canonicalQuery: {
          q: debouncedQuery.trim(), entityType, radiusKm: location ? radiusKm : undefined,
          professionId, serviceId, instrumentId,
          countryIds: taxonomySelection.countryIds, regionIds: taxonomySelection.regionIds,
          cityIds: taxonomySelection.cityIds, genreIds: taxonomySelection.genreIds,
          remote: remoteOnly, available: availableOnly,
        },
        alertsEnabled: true,
        alertFrequency: 'daily',
      });
      showToast(copy.savedSearchToast, 5000);
    } catch (error) {
      Alert.alert(copy.saveSearchFailed, describeApiError(error, copy.tryAgain));
    }
  }, [copy, showToast, availableOnly, debouncedQuery, entityType, instrumentId, location, professionId, radiusKm, remoteOnly, router, selectedCityName, serviceId, taxonomySelection, token]);

  const openItem = useCallback((item: DirectorySearchItem) => {
    analytics.capture('directory_result_opened', {
      platform: 'mobile', entity_type: item.type, entity_id: item.id, sponsored: item.sponsored,
    });
    const { kind, identifier } = directoryTarget(item);
    router.push(`/directory/${kind}/${encodeURIComponent(identifier)}` as Href);
  }, [analytics, router]);

  const renderResult = useCallback(({ item }: { item: DirectorySearchItem }) => (
    <ResultCard item={item} compact={viewMode === 'grid'} onOpen={() => openItem(item)} />
  ), [openItem, viewMode]);

  const advancedFilterCount = [location, professionId, serviceId, instrumentId, remoteOnly, availableOnly].filter(Boolean).length;

  const header = (
    <View style={styles.headerContent}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{copy.title}</Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{copy.subtitle}</Text>
      <TextInput
        accessibilityLabel={copy.searchLabel}
        placeholder={copy.searchPlaceholder}
        placeholderTextColor={colors.textSecondary}
        value={query}
        onChangeText={setQuery}
        returnKeyType="search"
        style={[styles.searchInput, { color: colors.textPrimary, backgroundColor: colors.surfaceRaised, borderColor: colors.border }]}
      />
      <TaxonomyFilterBar
        filters={taxonomyFilters}
        options={taxonomyOptions.data}
        optionsLoading={taxonomyOptions.isLoading}
        optionsError={taxonomyOptions.isError}
        facets={search.data?.pages[0]?.facets.taxonomy}
        language={language}
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {entityOptions(copy).map((option) => (
          <FilterChip key={option.id} label={option.label} selected={entityType === option.id} onPress={() => setEntityType(option.id)} />
        ))}
      </ScrollView>
      <View style={styles.actionsRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: moreFiltersOpen }}
          accessibilityLabel={advancedFilterCount ? copy.moreFiltersActiveLabel(advancedFilterCount) : copy.moreFilters}
          style={[styles.secondaryButton, styles.moreFiltersButton, { borderColor: advancedFilterCount ? colors.actionPrimary : colors.border }]}
          onPress={() => setMoreFiltersOpen((open) => !open)}
        >
          <Text style={{ color: colors.textPrimary, fontWeight: advancedFilterCount ? '700' : '500' }}>
            {advancedFilterCount ? copy.moreFiltersActive(advancedFilterCount) : copy.moreFilters}
          </Text>
          <MaterialCommunityIcons name={moreFiltersOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textSecondary} />
        </Pressable>
        <Pressable accessibilityRole="button" style={[styles.secondaryButton, { borderColor: colors.border }]} onPress={() => router.push(token?.trim() ? '/directory/manage' : { pathname: '/auth', params: { returnTo: '/directory/manage' } })}>
          <Text style={{ color: colors.textPrimary }}>{copy.manage}</Text>
        </Pressable>
      </View>
      {moreFiltersOpen ? (
        <View style={[styles.moreFilters, { borderColor: colors.borderSubtle, backgroundColor: colors.surface }]}>
          <View style={styles.actionsRow}>
            <Pressable accessibilityRole="button" style={[styles.secondaryButton, { borderColor: colors.border }]} onPress={() => void requestLocation()}>
              <Text style={{ color: colors.textPrimary }}>{location ? copy.locationActive : copy.useLocation}</Text>
            </Pressable>
            {location ? (
              <Pressable accessibilityRole="button" style={[styles.secondaryButton, { borderColor: colors.border }]} onPress={() => setLocation(undefined)}>
                <Text style={{ color: colors.textPrimary }}>{copy.removeLocation}</Text>
              </Pressable>
            ) : null}
          </View>
          {location ? (
            <View style={styles.chipRow}>
              {[10, 25, 50, 100].map((radius) => (
                <FilterChip key={radius} label={`${radius} km`} selected={radiusKm === radius} onPress={() => setRadiusKm(radius)} />
              ))}
            </View>
          ) : null}
          <TaxonomyFilterRow label={copy.profession} allLabel={copy.all} items={taxonomies.data?.professions ?? []} selectedId={professionId} onSelect={setProfessionId} />
          <TaxonomyFilterRow label={copy.service} allLabel={copy.all} items={taxonomies.data?.serviceOfferings ?? []} selectedId={serviceId} onSelect={setServiceId} />
          <TaxonomyFilterRow label={copy.instrument} allLabel={copy.all} items={taxonomies.data?.instruments ?? []} selectedId={instrumentId} onSelect={setInstrumentId} />
          <View style={styles.chipRow}>
            <FilterChip label={copy.remote} selected={remoteOnly} onPress={() => setRemoteOnly((value) => !value)} />
            <FilterChip label={copy.available} selected={availableOnly} onPress={() => setAvailableOnly((value) => !value)} />
          </View>
        </View>
      ) : null}
      <View accessibilityLabel={copy.resultsView} style={styles.segmented}>
        {modeOptions(copy).map((option) => (
          <FilterChip key={option.id} label={option.label} selected={viewMode === option.id} onPress={() => setViewMode(option.id)} />
        ))}
      </View>
      {sponsored.length ? (
        <View style={[styles.sponsoredBox, { borderColor: colors.warningBorder, backgroundColor: colors.warningSurface }]}>
          <Text style={[styles.label, { color: colors.textPrimary }]}>{copy.sponsored}</Text>
          {sponsored.map((item) => <ResultCard key={`${item.type}:${item.id}`} item={item} onOpen={() => openItem(item)} />)}
        </View>
      ) : null}
      <View style={styles.resultsRow}>
        <Text accessibilityRole="header" style={[styles.resultsTitle, { color: colors.textPrimary }]}>{search.isError && !search.data ? copy.results : directoryResultCountLabel(search.data?.pages[0]?.facets.total ?? 0, locale)}</Text>
        <Pressable accessibilityRole="button" accessibilityHint={copy.saveSearchHint} style={styles.saveSearchButton} onPress={() => void saveSearch()}>
          <MaterialCommunityIcons name="bell-plus-outline" size={18} color={colors.actionPrimary} />
          <Text style={{ color: colors.actionPrimary, fontWeight: '700' }}>{copy.saveSearch}</Text>
        </Pressable>
      </View>
    </View>
  );

  // A failed search is not "no matches": say so and offer to retry.
  const searchFailed = search.isError && items.length === 0;

  if (!taxonomyFilters.ready || search.isLoading || taxonomies.isLoading) {
    return <SafeAreaView edges={TAB_SAFE_AREA_EDGES} style={[styles.centered, { backgroundColor: colors.canvas }]}><ActivityIndicator accessibilityLabel={copy.searching} color={colors.actionPrimary} /></SafeAreaView>;
  }

  if (viewMode === 'map') {
    return (
      <SafeAreaView edges={TAB_SAFE_AREA_EDGES} style={[styles.screen, { backgroundColor: colors.canvas }]}>
        <ScrollView contentContainerStyle={styles.listContent}>
          {header}
          {searchFailed ? <SearchErrorState onRetry={() => void search.refetch()} retrying={search.isRefetching} /> : <MapResults items={items} />}
        </ScrollView>
        <Toast opacity={toast.opacity} message={toast.message} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={TAB_SAFE_AREA_EDGES} style={[styles.screen, { backgroundColor: colors.canvas }]}>
      <FlatList
        testID="directoryResults"
        key={viewMode}
        data={items}
        keyExtractor={(item) => `${item.type}:${item.id}`}
        renderItem={renderResult}
        numColumns={viewMode === 'grid' ? 2 : 1}
        columnWrapperStyle={viewMode === 'grid' ? styles.gridRow : undefined}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={header}
        ListEmptyComponent={searchFailed
          ? <SearchErrorState onRetry={() => void search.refetch()} retrying={search.isRefetching} />
          : <EmptyState hasQuery={Boolean(debouncedQuery.trim())} />}
        ListFooterComponent={search.hasNextPage ? <ActivityIndicator color={colors.actionPrimary} /> : null}
        onEndReached={() => { if (search.hasNextPage && !search.isFetchingNextPage) void search.fetchNextPage(); }}
        refreshControl={<RefreshControl refreshing={search.isRefetching} onRefresh={() => void search.refetch()} />}
      />
      <Toast opacity={toast.opacity} message={toast.message} />
    </SafeAreaView>
  );
}

function TaxonomyFilterRow({
  label,
  allLabel,
  items,
  selectedId,
  onSelect,
}: {
  label: string;
  allLabel: string;
  items: Array<{ id: string; name: string }>;
  selectedId?: string;
  onSelect: (id: string | undefined) => void;
}) {
  const { colors } = useAppTheme();
  if (!items.length) return null;
  return (
    <View style={styles.taxonomyFilter}>
      <Text style={[styles.label, { color: colors.textPrimary }]}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        <FilterChip label={allLabel} selected={!selectedId} onPress={() => onSelect(undefined)} />
        {items.map((item) => (
          <FilterChip key={item.id} label={item.name} selected={item.id === selectedId} onPress={() => onSelect(item.id)} />
        ))}
      </ScrollView>
    </View>
  );
}

function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, { borderColor: selected ? colors.actionPrimary : colors.border, backgroundColor: selected ? colors.selected : colors.surface }]}
    >
      <Text style={{ color: colors.textPrimary, fontWeight: selected ? '700' : '500' }}>{label}</Text>
    </Pressable>
  );
}

// Event cards show when the event starts (the search item's effectiveAt).
// Search items carry no zone of their own, so they use the user's zone, then the phone's.
const formatEventDate = (value: string | null | undefined, userTimeZone?: string | null, locale = 'es-EC') => {
  if (!value) return null;
  return formatEventMoment(value, { locale, userTimeZone, fallback: '' }) || null;
};

function ResultCard({ item, compact = false, onOpen }: { item: DirectorySearchItem; compact?: boolean; onOpen: () => void }) {
  const { colors } = useAppTheme();
  const target = directoryTarget(item);
  const { timezone, locale } = useUserSettings();
  const copy = useDirectoryCopy();
  const eventDate = item.type === 'event' ? formatEventDate(item.effectiveAt, timezone, copy.dateLocale) : null;
  return (
    <View style={[styles.card, compact && styles.cardCompact, { backgroundColor: colors.surfaceRaised, borderColor: colors.borderSubtle }]}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${item.title}, ${item.location.city ?? copy.locationNotGiven}`}
        onPress={onOpen}
        style={styles.cardLink}
      >
        <DirectoryPreviewImage kind={item.type} imageUrl={item.imageUrl} label={item.title} aspectRatio={compact ? 4 / 3 : 16 / 9} />
        <Text style={[styles.kind, { color: colors.actionPrimary }]}>{directoryKindLabel(item.type, locale).toUpperCase()}</Text>
        <Text numberOfLines={2} style={[styles.cardTitle, { color: colors.textPrimary }]}>{item.title}</Text>
        {item.subtitle ? <Text numberOfLines={2} style={{ color: colors.textSecondary }}>{item.subtitle}</Text> : null}
        {eventDate ? <Text accessibilityLabel={copy.eventDate(eventDate)} style={[styles.badge, { color: colors.actionPrimary }]}>{eventDate}</Text> : null}
        {item.summary ? <Text numberOfLines={compact ? 3 : 4} style={[styles.cardSummary, { color: colors.textSecondary }]}>{item.summary}</Text> : null}
        <Text style={{ color: colors.textSecondary }}>
          {item.location.city ?? (item.type === 'event' || item.type === 'venue' ? copy.locationNotGivenTitle : copy.remoteAvailable)}{item.location.distanceKm != null ? ` · ~${item.location.distanceKm} km` : ''}
        </Text>
        {item.sourceProfile ? <Text style={[styles.badge, { color: colors.actionPrimary }]}>{copy.viewProfile}</Text> : null}
      </Pressable>
      <View style={styles.actionsRow}>
        {item.modality?.remote ? <Text style={[styles.badge, { color: colors.success }]}>{copy.remote}</Text> : null}
        {item.modality?.travel ? <Text style={[styles.badge, { color: colors.success }]}>{copy.travels}</Text> : null}
        <Pressable accessibilityRole="button" style={styles.cardAction} onPress={() => void shareDirectoryEntry(item.title, target.kind, target.identifier, target.canonicalPath)}>
          <Text style={{ color: colors.actionPrimary }}>{copy.share}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function MapResults({ items }: { items: DirectorySearchItem[] }) {
  const { colors } = useAppTheme();
  const copy = useDirectoryCopy();
  const located = items.filter((item) => item.location.latitude != null && item.location.longitude != null);
  return (
    <View accessibilityLabel={copy.mapLabel} style={[styles.mapBox, { backgroundColor: colors.infoSurface, borderColor: colors.infoBorder }]}>
      <Text accessibilityRole="header" style={[styles.resultsTitle, { color: colors.textPrimary }]}>{copy.mapTitle}</Text>
      <Text style={{ color: colors.textSecondary }}>{copy.mapPrivacy}</Text>
      {located.length ? located.map((item) => (
        <Pressable
          key={`${item.type}:${item.id}`}
          accessibilityRole="link"
          style={[styles.mapMarker, { backgroundColor: colors.surfaceRaised, borderColor: colors.border }]}
          onPress={() => void Linking.openURL(`https://www.openstreetmap.org/?mlat=${item.location.latitude}&mlon=${item.location.longitude}#map=12/${item.location.latitude}/${item.location.longitude}`)}
        >
          <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{item.title}</Text>
          <Text style={{ color: colors.actionPrimary }}>{copy.mapOpen}</Text>
        </Pressable>
      )) : <Text style={{ color: colors.textSecondary }}>{copy.mapEmpty}</Text>}
    </View>
  );
}

function SearchErrorState({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  const { colors } = useAppTheme();
  const copy = useDirectoryCopy();
  return (
    <View style={styles.empty} accessibilityRole="alert">
      <Text accessibilityRole="header" style={[styles.resultsTitle, { color: colors.textPrimary }]}>{copy.errorTitle}</Text>
      <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>{copy.errorBody}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: retrying, busy: retrying }}
        disabled={retrying}
        style={[styles.secondaryButton, { borderColor: colors.actionPrimary }]}
        onPress={onRetry}
      >
        <Text style={{ color: colors.actionPrimary, fontWeight: '800' }}>{retrying ? copy.retrying : copy.retry}</Text>
      </Pressable>
    </View>
  );
}

function EmptyState({ hasQuery }: { hasQuery: boolean }) {
  const { colors } = useAppTheme();
  const copy = useDirectoryCopy();
  return (
    <View style={styles.empty}>
      <Text accessibilityRole="header" style={[styles.resultsTitle, { color: colors.textPrimary }]}>{copy.emptyTitle}</Text>
      <Text style={{ color: colors.textSecondary }}>{hasQuery ? copy.emptyWithQuery : copy.emptyWithoutQuery}</Text>
    </View>
  );
}

// The tab bar already clears the system navigation area.
const TAB_SAFE_AREA_EDGES = ['top', 'left', 'right'] as const;

const styles = StyleSheet.create({
  screen: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { padding: 16, paddingBottom: 40, gap: 12 },
  headerContent: { gap: 12, marginBottom: 8 },
  title: { fontSize: 24, lineHeight: 29, fontWeight: '900' },
  subtitle: { fontSize: 14, lineHeight: 20 },
  searchInput: { minHeight: 52, borderWidth: 1, borderRadius: 14, paddingHorizontal: 16, fontSize: 16 },
  label: { fontSize: 14, fontWeight: '800' },
  taxonomyFilter: { gap: 6 },
  chipRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  chip: { minHeight: 42, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  segmented: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  actionsRow: { flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
  secondaryButton: { minHeight: 44, borderRadius: 12, paddingHorizontal: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  resultsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  resultsTitle: { fontSize: 19, fontWeight: '800' },
  saveSearchButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  moreFiltersButton: { flexDirection: 'row', gap: 4 },
  moreFilters: { borderWidth: 1, borderRadius: 16, padding: 12, gap: 12 },
  card: { flex: 1, borderWidth: 1, borderRadius: 16, padding: 16, gap: 8, marginBottom: 12 },
  cardLink: { gap: 8 },
  cardAction: { minHeight: 44, minWidth: 88, alignItems: 'center', justifyContent: 'center' },
  cardCompact: { minWidth: 0 },
  gridRow: { gap: 12 },
  kind: { fontSize: 11, letterSpacing: 1.2, fontWeight: '900' },
  cardTitle: { fontSize: 17, lineHeight: 22, fontWeight: '800' },
  cardSummary: { fontSize: 14, lineHeight: 20 },
  badge: { fontSize: 12, fontWeight: '800' },
  sponsoredBox: { borderWidth: 1, borderRadius: 16, padding: 12, gap: 8 },
  mapBox: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 12, minHeight: 360 },
  mapMarker: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  empty: { padding: 28, alignItems: 'center', gap: 8 },
});
