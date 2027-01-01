import { eventExperienceLanguage, savedEventCopy } from '../../src/localization/eventExperienceCopy';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar } from 'react-native-calendars';

import { Events } from '../../src/api/events';
import { EventCard } from '../../src/components/EventCard';
import { useDebouncedValue } from '../../src/hooks/useDebouncedValue';
import type { EventCityInput, SocialEvent } from '../../src/types';
import { loadSavedEventSnapshot, toggleSavedEvent } from '../../src/lib/savedEvents';
import { useUserSettings } from '../../src/providers/UserSettingsProvider';
import { useAuth } from '../../src/providers/AuthProvider';
import { useAnalytics } from '../../src/analytics/AnalyticsProvider';
import { useAppTheme } from '../../src/theme/ThemeProvider';
import { EventListSkeleton } from '../../src/components/skeletons/EventListSkeleton';
import { impactLight } from '../../src/utils/haptics';
import { recordFirstValueCompletion } from '../../src/lib/firstValueCompletion';
import { usePartyOwnership } from '../../src/hooks/usePartyOwnership';
import { Taxonomy } from '../../src/api/taxonomy';
import { TaxonomyFilterBar } from '../../src/features/taxonomyFilters/TaxonomyFilterBar';
import {
  resolveTaxonomyLanguage,
  taxonomySelectionKey,
  type TaxonomyRouteParams,
} from '../../src/features/taxonomyFilters/taxonomyFilterModel';
import { useSurfaceTaxonomyFilters, useTaxonomyFilterOptions } from '../../src/features/taxonomyFilters/useTaxonomyFilters';
import { resolveEventTimeZone } from '../../src/lib/time';
import { describeApiError } from '../../src/api/client';


const EVENTS_SCREEN_COPY = {
  es: {
    pendingSyncTitle: 'Cambio pendiente de sincronización',
    pendingSyncBody: 'Lo guardamos en este dispositivo y lo sincronizaremos con tu cuenta cuando vuelva la conexión.',
    saveQueueFailed: 'El cambio no se pudo guardar ni poner en cola. Comprueba la sesión y el almacenamiento e inténtalo nuevamente.',
    citiesSaveFailed: 'No pudimos guardar tus ciudades',
    tryAgain: 'Inténtalo de nuevo.',
    citiesLoadFailed: 'No pudimos cargar tus ciudades',
    checkConnection: 'Comprueba tu conexión e inténtalo nuevamente.',
    missingCityTitle: 'Falta la ciudad',
    missingCityBody: 'Escribe el nombre de la ciudad.',
    invalidCountryTitle: 'País inválido',
    invalidCountryBody: 'Usa el código ISO de dos letras, por ejemplo EC, CO o MX.',
    savedLoadFailedBody: 'Comprueba tu conexión, sesión y almacenamiento e inténtalo nuevamente.',
    loadFailed: 'No se pudieron cargar los eventos',
    retryLabel: 'Reintentar cargar eventos',
    title: 'Eventos',
    viewList: 'Ver en lista',
    viewCalendar: 'Ver en calendario',
    manageCitiesLabel: 'Administrar ciudades suscritas',
    cities: 'Ciudades',
    searchPlaceholder: 'Buscar eventos, artistas o ciudades',
    myCitiesLabel: 'Ver eventos de mis ciudades',
    myCities: 'Mis ciudades',
    allCitiesLabel: 'Ver eventos de todas las ciudades',
    allCities: 'Todas',
    allEventsLabel: 'Mostrar todos los eventos',
    allEvents: 'Todos',
    savedTab: (count: number) => `Guardados (${count})`,
    noEventsOnDate: 'No hay eventos en esta fecha',
    noSearchMatches: 'No encontramos eventos que coincidan con tu búsqueda',
    addCitiesEmpty: 'Añade ciudades para ver los eventos que ocurren cerca de ti',
    noUpcoming: 'No hay próximos eventos publicados',
    chooseCitiesLabel: 'Elegir ciudades para seguir eventos',
    chooseCities: 'Elegir ciudades',
    yourCities: 'Tus ciudades',
    cityImportNote: 'Importaremos eventos de estas ciudades cada seis horas.',
    closeCitiesLabel: 'Cerrar selector de ciudades',
    close: 'Cerrar',
    removeCityLabel: (city: string) => `Quitar ${city}`,
    noCities: 'Todavía no sigues ninguna ciudad.',
    cityPlaceholder: 'Ciudad',
    cityNameLabel: 'Nombre de ciudad',
    countryCodeLabel: 'Código de país',
    addCityLabel: 'Añadir ciudad a la lista',
    add: 'Añadir',
    saveCitiesLabel: 'Guardar ciudades suscritas',
    saveCities: 'Guardar ciudades',
  },
  en: {
    pendingSyncTitle: 'Change waiting to sync',
    pendingSyncBody: 'We saved it on this device and will sync it with your account when the connection is back.',
    saveQueueFailed: 'The change could not be saved or queued. Check your session and storage and try again.',
    citiesSaveFailed: 'We couldn’t save your cities',
    tryAgain: 'Please try again.',
    citiesLoadFailed: 'We couldn’t load your cities',
    checkConnection: 'Check your connection and try again.',
    missingCityTitle: 'City missing',
    missingCityBody: 'Type the name of the city.',
    invalidCountryTitle: 'Invalid country',
    invalidCountryBody: 'Use the two-letter ISO code, for example EC, CO or MX.',
    savedLoadFailedBody: 'Check your connection, session and storage and try again.',
    loadFailed: 'Events could not be loaded',
    retryLabel: 'Retry loading events',
    title: 'Events',
    viewList: 'View as list',
    viewCalendar: 'View as calendar',
    manageCitiesLabel: 'Manage followed cities',
    cities: 'Cities',
    searchPlaceholder: 'Search events, artists or cities',
    myCitiesLabel: 'Show events in my cities',
    myCities: 'My cities',
    allCitiesLabel: 'Show events in all cities',
    allCities: 'All',
    allEventsLabel: 'Show all events',
    allEvents: 'All',
    savedTab: (count: number) => `Saved (${count})`,
    noEventsOnDate: 'No events on this date',
    noSearchMatches: 'No events match your search',
    addCitiesEmpty: 'Add cities to see the events happening near you',
    noUpcoming: 'No upcoming events published',
    chooseCitiesLabel: 'Choose cities to follow events',
    chooseCities: 'Choose cities',
    yourCities: 'Your cities',
    cityImportNote: 'We’ll import events from these cities every six hours.',
    closeCitiesLabel: 'Close city selector',
    close: 'Close',
    removeCityLabel: (city: string) => `Remove ${city}`,
    noCities: 'You’re not following any city yet.',
    cityPlaceholder: 'City',
    cityNameLabel: 'City name',
    countryCodeLabel: 'Country code',
    addCityLabel: 'Add city to the list',
    add: 'Add',
    saveCitiesLabel: 'Save followed cities',
    saveCities: 'Save cities',
  },
};

type ViewMode = 'calendar' | 'list';
type EventScope = 'all' | 'saved';
type DiscoveryScope = 'subscribed' | 'all';

const toLocalDateKey = (value: string | Date, userTimeZone: string, eventTimeZone?: string | null): string => {
  // Event zone first, then the user's, then the phone's; an invalid stored zone never throws.
  const timeZone = resolveEventTimeZone(eventTimeZone, userTimeZone);
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return typeof value === 'string' ? value.split('T')[0] ?? '' : '';
  }
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  const day = parts.find((part) => part.type === 'day')?.value ?? '';
  return `${year}-${month}-${day}`;
};

export default function EventsScreen() {
  const qc = useQueryClient();
  const router = useRouter();
  const { colors } = useAppTheme();
  const analytics = useAnalytics();
  const { partyId, token } = useAuth();
  const ownsParty = usePartyOwnership(partyId);
  const { locale, timezone, countryCode } = useUserSettings();
  const savedCopy = savedEventCopy[eventExperienceLanguage(locale)];
  const copy = EVENTS_SCREEN_COPY[eventExperienceLanguage(locale)];
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [eventScope, setEventScope] = useState<EventScope>('all');
  const [discoveryScope, setDiscoveryScope] = useState<DiscoveryScope>('subscribed');
  const [scopeChosenByUser, setScopeChosenByUser] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(() => toLocalDateKey(new Date(), timezone));
  const [searchFilter, setSearchFilter] = useState('');
  const [showCityModal, setShowCityModal] = useState(false);
  const [draftCities, setDraftCities] = useState<EventCityInput[]>([]);
  const [newCityName, setNewCityName] = useState('');
  const [newCountryCode, setNewCountryCode] = useState(countryCode ?? 'EC');
  const debouncedSearch = useDebouncedValue(searchFilter, 250);
  const [refreshing, setRefreshing] = useState(false);

  // TAX-FILTER-001: place and genre filters shared with the other sections.
  const routeParams = useLocalSearchParams() as TaxonomyRouteParams;
  const taxonomyLanguage = resolveTaxonomyLanguage(locale);
  const taxonomyOptions = useTaxonomyFilterOptions();
  const taxonomyFilters = useSurfaceTaxonomyFilters({ routeParams });
  const taxonomySelection = taxonomyFilters.selection;
  const taxonomyKey = taxonomySelectionKey(taxonomySelection);

  const { data: events, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['events', 'buyer-upcoming', discoveryScope, taxonomyKey],
    enabled: taxonomyFilters.ready,
    queryFn: () => Events.list({ upcomingOnly: true, scope: discoveryScope, taxonomy: taxonomySelection })
  });

  // Per-value counts need a session; signed-out viewers see the lists without counts.
  const eventFacetsQuery = useQuery({
    queryKey: ['events', 'taxonomy-facets', discoveryScope, taxonomyKey],
    enabled: taxonomyFilters.ready && Boolean(token?.trim()),
    queryFn: () => Taxonomy.eventFacets(taxonomySelection, { scope: discoveryScope, startAfter: new Date().toISOString() }),
    staleTime: 60_000,
  });

  const citySubscriptionsQuery = useQuery({
    queryKey: ['event-city-subscriptions'],
    queryFn: Events.getCitySubscriptions,
  });

  // Someone who follows no city yet would land on an empty list; start them on
  // all events until they pick a scope themselves.
  const followsNoCity = citySubscriptionsQuery.data?.length === 0;
  useEffect(() => {
    if (followsNoCity && !scopeChosenByUser) setDiscoveryScope('all');
  }, [followsNoCity, scopeChosenByUser]);

  const savedEventIdsQuery = useQuery({
    queryKey: ['saved-event-ids', partyId],
    queryFn: () => loadSavedEventSnapshot(
      partyId as string,
      () => ownsParty(partyId),
    ),
    enabled: Boolean(partyId),
  });

  const savedEventIds = useMemo(() => savedEventIdsQuery.data?.ids ?? [], [savedEventIdsQuery.data]);

  const savedEventsQuery = useQuery({
    queryKey: ['saved-events', partyId, 'browse', savedEventIds],
    enabled: savedEventIds.length > 0,
    queryFn: async () => {
      const settled = await Promise.allSettled(savedEventIds.map((savedEventId) => Events.getById(savedEventId)));
      const resolved = settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
      return { events: resolved, unavailableCount: settled.filter(result => result.status === 'rejected').length };
    }
  });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (eventScope === 'saved') {
        await savedEventIdsQuery.refetch();
        await qc.invalidateQueries({ queryKey: ['saved-events', partyId] });
      } else {
        await refetch();
      }
    } finally {
      setRefreshing(false);
    }
  }, [eventScope, partyId, qc, refetch, savedEventIdsQuery]);

  const saveToggleMutation = useMutation({
    mutationFn: ({ eventId, ownerPartyId }: { eventId: string; ownerPartyId: string }) =>
      toggleSavedEvent(
        ownerPartyId,
        eventId,
        () => ownsParty(ownerPartyId),
      ),
    onSuccess: async ({ saved, serverAcknowledged }, { eventId, ownerPartyId }) => {
      qc.invalidateQueries({ queryKey: ['saved-event-ids', ownerPartyId] });
      qc.invalidateQueries({ queryKey: ['saved-events', ownerPartyId] });
      if (!ownsParty(ownerPartyId)) return;
      void impactLight();
      if (!serverAcknowledged) {
        Alert.alert(
          copy.pendingSyncTitle,
          copy.pendingSyncBody,
        );
        return;
      }
      analytics.capture('feature_favorite_changed', {
        platform: 'mobile',
        event_id: eventId,
        action: saved ? 'saved' : 'unsaved',
      });
      if (saved) void recordFirstValueCompletion(
        ownerPartyId,
        'event_saved',
        () => ownsParty(ownerPartyId),
        analytics,
      );
    },
    onError: (_error, { ownerPartyId }) => {
      if (!ownsParty(ownerPartyId)) return;
      Alert.alert(
        savedCopy.updateFailureTitle,
        copy.saveQueueFailed,
      );
    },
  });

  const citySubscriptionsMutation = useMutation({
    mutationFn: Events.replaceCitySubscriptions,
    onSuccess: (cities) => {
      setDraftCities(cities.map((city) => ({
        name: city.name,
        countryCode: city.countryCode,
        timeZone: city.timeZone,
      })));
      setShowCityModal(false);
      qc.invalidateQueries({ queryKey: ['event-city-subscriptions'] });
      qc.invalidateQueries({ queryKey: ['events'] });
    },
    onError: (error) => {
      Alert.alert(
        copy.citiesSaveFailed,
        describeApiError(error, copy.tryAgain),
      );
    },
  });

  const openCityModal = useCallback(() => {
    if (citySubscriptionsQuery.isError) {
      Alert.alert(
        copy.citiesLoadFailed,
        copy.checkConnection,
      );
      return;
    }
    if (citySubscriptionsQuery.isLoading) return;
    setDraftCities((citySubscriptionsQuery.data ?? []).map((city) => ({
      name: city.name,
      countryCode: city.countryCode,
      timeZone: city.timeZone,
    })));
    setShowCityModal(true);
  }, [
    copy,
    citySubscriptionsQuery.data,
    citySubscriptionsQuery.isError,
    citySubscriptionsQuery.isLoading,
  ]);

  const addDraftCity = useCallback(() => {
    const name = newCityName.trim();
    const countryCode = newCountryCode.trim().toUpperCase();
    if (!name) {
      Alert.alert(copy.missingCityTitle, copy.missingCityBody);
      return;
    }
    if (!/^[A-Z]{2}$/.test(countryCode)) {
      Alert.alert(copy.invalidCountryTitle, copy.invalidCountryBody);
      return;
    }
    const alreadyAdded = draftCities.some(
      (city) =>
        city.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase()
        && city.countryCode.toUpperCase() === countryCode,
    );
    if (!alreadyAdded) {
      setDraftCities((current) => [...current, { name, countryCode }]);
    }
    setNewCityName('');
  }, [copy, draftCities, newCityName, newCountryCode]);

  const effectiveEvents = useMemo(() => {
    const source = eventScope === 'saved' ? savedEventsQuery.data?.events ?? [] : events ?? [];
    const needle = debouncedSearch.trim().toLocaleLowerCase(locale);
    return source
      .filter((event) => {
        if (!event.isPublic || !event.publicListable) return false;
        if (!needle) return true;
        return [
          event.title,
          event.venue?.name,
          event.venue?.city,
          ...(event.artists?.map((artist) => artist.name) ?? []),
        ].some((value) => value?.toLocaleLowerCase(locale).includes(needle));
      })
      .sort((left, right) => new Date(left.startTime).getTime() - new Date(right.startTime).getTime());
  }, [debouncedSearch, eventScope, events, locale, savedEventsQuery.data]);

  const searchQuery = debouncedSearch.trim();
  const hasSearchNoResults = searchQuery.length > 0 && effectiveEvents.length === 0;

  useEffect(() => {
    if (hasSearchNoResults) {
      analytics.capture('feature_search_no_results', {
        platform: 'mobile',
        query: searchQuery,
        scope: eventScope,
        discovery_scope: discoveryScope,
      });
    }
  }, [hasSearchNoResults, searchQuery, eventScope, discoveryScope, analytics]);

  const eventsByDate = useMemo(() => {
    if (!effectiveEvents.length) return {};
    
    const grouped: Record<string, SocialEvent[]> = {};
    effectiveEvents.forEach(event => {
      const date = toLocalDateKey(event.startTime, timezone, event.timezone);
      if (!date) return;
      if (!grouped[date]) grouped[date] = [];
      grouped[date].push(event);
    });
    return grouped;
  }, [effectiveEvents, timezone]);

  const selectedDateEvents = useMemo(() => {
    return eventsByDate[selectedDate] || [];
  }, [eventsByDate, selectedDate]);

  const markedDates = useMemo(() => {
    interface MarkedDateStyle {
      marked?: boolean;
      dotColor?: string;
      selected?: boolean;
      selectedColor?: string;
    }
    const marked: Record<string, MarkedDateStyle> = {};
    Object.keys(eventsByDate).forEach(date => {
      marked[date] = { marked: true, dotColor: colors.actionPrimary };
    });
    marked[selectedDate] = { ...marked[selectedDate], selected: true, selectedColor: colors.actionPrimary };
    return marked;
  }, [colors.actionPrimary, eventsByDate, selectedDate]);

  const handleToggleSaved = useCallback(async (eventId: string) => {
    if (!partyId) {
      Alert.alert(savedCopy.signInTitle, savedCopy.signInBody, [
        { text: savedCopy.later, style: 'cancel' },
        { text: savedCopy.signIn, onPress: () => router.push({ pathname: '/auth', params: { intent: 'events', returnTo: '/(tabs)/events' } }) },
      ]);
      return;
    }
    if (savedEventIdsQuery.isError) {
      const result = await savedEventIdsQuery.refetch();
      if (result.isError) {
        Alert.alert(
          savedCopy.loadFailureTitle,
          copy.savedLoadFailedBody,
        );
      }
      return;
    }
    if (savedEventIdsQuery.isLoading || !savedEventIdsQuery.data) return;
    const isCurrentlySaved = savedEventIds.includes(eventId);
    if (isCurrentlySaved) {
      Alert.alert(
        savedCopy.removeConfirmTitle,
        savedCopy.removeConfirmBody,
        [
          { text: savedCopy.cancel, style: 'cancel' },
          { text: savedCopy.remove, style: 'destructive', onPress: () => saveToggleMutation.mutate({ eventId, ownerPartyId: partyId }) },
        ],
      );
    } else {
      saveToggleMutation.mutate({ eventId, ownerPartyId: partyId });
    }
  }, [copy, partyId, saveToggleMutation, savedEventIds, savedEventIdsQuery, savedCopy, router]);

  const isCardUpdating = useCallback((eventId: string) => (
    saveToggleMutation.isPending && saveToggleMutation.variables?.eventId === eventId
  ), [saveToggleMutation.isPending, saveToggleMutation.variables]);

  const renderEventItem = useCallback(({ item }: { item: SocialEvent }) => (
    <EventCard
      event={item}
      saved={savedEventIds.includes(String(item.id))}
      onToggleSaved={() => void handleToggleSaved(String(item.id))}
      saveStatus={!partyId ? 'ready' : savedEventIdsQuery.isError ? 'unavailable'
        : savedEventIdsQuery.isLoading || !savedEventIdsQuery.data ? 'loading'
          : isCardUpdating(String(item.id)) ? 'updating' : 'ready'}
    />
  ), [handleToggleSaved, isCardUpdating, partyId, savedEventIds, savedEventIdsQuery.data, savedEventIdsQuery.isError, savedEventIdsQuery.isLoading]);

  const keyExtractor = useCallback((item: SocialEvent) => String(item.id), []);

  const listLoading = eventScope === 'saved'
    ? (savedEventIdsQuery.isLoading || (savedEventIds.length > 0 && savedEventsQuery.isLoading))
    : isLoading || !taxonomyFilters.ready;

  const listError = eventScope === 'saved'
    ? (savedEventIdsQuery.isError || savedEventsQuery.isError)
    : isError;

  const hasListData = eventScope === 'saved' ? !!savedEventsQuery.data : !!events;
  if (listLoading && !hasListData) {
    return (
      <SafeAreaView style={styles.center} edges={['top']}>
        <EventListSkeleton />
      </SafeAreaView>
    );
  }

  if (listError) {
    return (
      <SafeAreaView style={styles.center} edges={['top']}>
        <Text style={[styles.error, { color: colors.danger }]} accessibilityLiveRegion="polite">{copy.loadFailed}</Text>
        <Text style={[styles.errorHelper, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">{copy.checkConnection}</Text>
        <TouchableOpacity
          style={[styles.retryButton, { backgroundColor: colors.actionPrimary }]}
          onPress={() => {
            if (eventScope === 'saved') {
              if (savedEventIdsQuery.isError) {
                void savedEventIdsQuery.refetch();
              } else {
                void savedEventsQuery.refetch();
              }
            } else {
              void refetch();
            }
          }}
          accessibilityRole="button"
          accessibilityLabel={copy.retryLabel}
        >
          <Text style={[styles.retryButtonText, { color: colors.actionPrimaryContrast }]}>{savedCopy.retry}</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]} edges={['top']}>
      {savedEventIdsQuery.data && savedEventIdsQuery.data.source !== 'server' ? (
        <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary }}>{savedCopy.cacheNotice}</Text>
      ) : null}
      {eventScope === 'saved' && (savedEventsQuery.data?.unavailableCount ?? 0) > 0 ? (
        <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary }}>{savedCopy.someUnavailable}</Text>
      ) : null}
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.canvas }]}>
        <Text style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header">{copy.title}</Text>
        <View style={styles.headerActions}>
          <View style={[styles.segmentGroup, styles.viewModeGroup, { borderColor: colors.borderSubtle }]} accessibilityRole="tablist">
            {([['list', 'format-list-bulleted', copy.viewList], ['calendar', 'calendar-month-outline', copy.viewCalendar]] as const).map(([mode, icon, label]) => (
              <TouchableOpacity
                key={mode}
                style={[styles.viewModeButton, viewMode === mode && { backgroundColor: colors.actionPrimary }]}
                onPress={() => setViewMode(mode)}
                accessibilityRole="tab"
                accessibilityLabel={label}
                accessibilityState={{ selected: viewMode === mode }}
              >
                <MaterialCommunityIcons name={icon} size={22} color={viewMode === mode ? colors.actionPrimaryContrast : colors.textSecondary} />
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity
            style={[
              styles.manageCitiesButton,
              { backgroundColor: colors.selected },
              citySubscriptionsQuery.isLoading && styles.manageCitiesButtonDisabled,
            ]}
            onPress={openCityModal}
            disabled={citySubscriptionsQuery.isLoading}
            accessibilityRole="button"
            accessibilityLabel={copy.manageCitiesLabel}
          >
            <Text style={[styles.manageCitiesButtonText, { color: colors.actionPrimary }]}>{copy.cities}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Search */}
      <View style={[styles.searchContainer, { backgroundColor: colors.surface }]}>
        <TextInput
          placeholder={copy.searchPlaceholder}
          placeholderTextColor={colors.textSecondary}
          value={searchFilter}
          onChangeText={setSearchFilter}
          style={[styles.searchInput, { borderColor: colors.borderSubtle, color: colors.textPrimary }]}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={copy.searchPlaceholder}
        />
        {isFetching && !isLoading ? <ActivityIndicator size="small" color={colors.actionPrimary} /> : null}
      </View>

      <View style={[styles.taxonomyContainer, { backgroundColor: colors.surface }]}>
        <TaxonomyFilterBar
          filters={taxonomyFilters}
          options={taxonomyOptions.data}
          optionsLoading={taxonomyOptions.isLoading}
          optionsError={taxonomyOptions.isError}
          facets={eventFacetsQuery.data}
          language={taxonomyLanguage}
        />
      </View>

      {/* Scope toggles: one row when the labels fit, two when they do not. */}
      <View style={[styles.toggleContainer, { backgroundColor: colors.surface }]}>
        <View style={[styles.segmentGroup, { borderColor: colors.borderSubtle }]} accessibilityRole="tablist">
          <TouchableOpacity
            style={[styles.segment, discoveryScope === 'subscribed' && { backgroundColor: colors.actionPrimary }]}
            onPress={() => { setScopeChosenByUser(true); setDiscoveryScope('subscribed'); }}
            accessibilityRole="tab"
            accessibilityLabel={copy.myCitiesLabel}
            accessibilityState={{ selected: discoveryScope === 'subscribed' }}
          >
            <Text numberOfLines={1} style={[styles.segmentText, { color: discoveryScope === 'subscribed' ? colors.actionPrimaryContrast : colors.textSecondary }]}>
              {copy.myCities}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segment, discoveryScope === 'all' && { backgroundColor: colors.actionPrimary }]}
            onPress={() => { setScopeChosenByUser(true); setDiscoveryScope('all'); }}
            accessibilityRole="tab"
            accessibilityLabel={copy.allCitiesLabel}
            accessibilityState={{ selected: discoveryScope === 'all' }}
          >
            <Text numberOfLines={1} style={[styles.segmentText, { color: discoveryScope === 'all' ? colors.actionPrimaryContrast : colors.textSecondary }]}>
              {copy.allCities}
            </Text>
          </TouchableOpacity>
        </View>
        <View style={[styles.segmentGroup, { borderColor: colors.borderSubtle }]} accessibilityRole="tablist">
          <TouchableOpacity
            style={[styles.segment, eventScope === 'all' && { backgroundColor: colors.actionPrimary }]}
            onPress={() => setEventScope('all')}
            accessibilityRole="tab"
            accessibilityLabel={copy.allEventsLabel}
            accessibilityState={{ selected: eventScope === 'all' }}
          >
            <Text numberOfLines={1} style={[styles.segmentText, { color: eventScope === 'all' ? colors.actionPrimaryContrast : colors.textSecondary }]}>
              {copy.allEvents}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segment, eventScope === 'saved' && { backgroundColor: colors.actionPrimary }]}
            onPress={() => setEventScope('saved')}
            accessibilityRole="tab"
            accessibilityLabel={savedCopy.showSavedAccessibility}
            accessibilityState={{ selected: eventScope === 'saved' }}
          >
            <Text numberOfLines={1} style={[styles.segmentText, { color: eventScope === 'saved' ? colors.actionPrimaryContrast : colors.textSecondary }]}>
              {copy.savedTab(savedEventIds.length)}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Content */}
      {viewMode === 'calendar' ? (
        <View style={styles.calendarContainer}>
          <Calendar
            current={selectedDate}
            onDayPress={day => setSelectedDate(day.dateString)}
            markedDates={markedDates}
            theme={{
              backgroundColor: colors.canvas,
              calendarBackground: colors.surface,
              monthTextColor: colors.textPrimary,
              dayTextColor: colors.textPrimary,
              textSectionTitleColor: colors.textSecondary,
              todayTextColor: colors.actionPrimary,
              selectedDayBackgroundColor: colors.actionPrimary,
              selectedDayTextColor: colors.actionPrimaryContrast,
              arrowColor: colors.actionPrimary,
              textDayFontFamily: undefined,
              textMonthFontFamily: undefined,
              textDayHeaderFontFamily: undefined,
            }}
          />

          {selectedDateEvents.length > 0 ? (
            <FlatList
              data={selectedDateEvents}
              renderItem={renderEventItem}
              keyExtractor={keyExtractor}
              style={styles.calendarList}
              contentContainerStyle={styles.calendarListContent}
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.actionPrimary} colors={[colors.actionPrimary]} />
              }
            />
          ) : (
            <View style={styles.empty}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {eventScope === 'saved' ? savedCopy.savedDateEmpty : copy.noEventsOnDate}
              </Text>
            </View>
          )}
        </View>
      ) : (
        <FlatList
          data={effectiveEvents}
          renderItem={renderEventItem}
          keyExtractor={keyExtractor}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.actionPrimary} colors={[colors.actionPrimary]} />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {debouncedSearch
                  ? copy.noSearchMatches
                  : eventScope === 'saved'
                    ? savedCopy.savedListEmpty
                    : discoveryScope === 'subscribed'
                      ? copy.addCitiesEmpty
                    : copy.noUpcoming}
              </Text>
              {!debouncedSearch && eventScope === 'all' && discoveryScope === 'subscribed' ? (
                <TouchableOpacity
                  style={[styles.emptyCitiesButton, { backgroundColor: colors.selected }]}
                  onPress={openCityModal}
                  disabled={citySubscriptionsQuery.isLoading}
                  accessibilityRole="button"
                  accessibilityLabel={copy.chooseCitiesLabel}
                  accessibilityState={{ disabled: citySubscriptionsQuery.isLoading }}
                >
                  <Text style={[styles.emptyCitiesButtonText, { color: colors.actionPrimary }]}>{copy.chooseCities}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          }
        />
      )}

      <Modal
        visible={showCityModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowCityModal(false)}
        accessibilityViewIsModal
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.cityModal, { backgroundColor: colors.surface }]}>
            <View style={styles.cityModalHeader}>
              <View style={styles.cityModalTitleGroup}>
                <Text style={[styles.cityModalTitle, { color: colors.textPrimary }]}>{copy.yourCities}</Text>
                <Text style={[styles.cityModalSubtitle, { color: colors.textSecondary }]}>
                  {copy.cityImportNote}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowCityModal(false)}
                accessibilityRole="button"
                accessibilityLabel={copy.closeCitiesLabel}
                hitSlop={8}
              >
                <Text style={[styles.cityModalClose, { color: colors.actionPrimary }]}>{copy.close}</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.cityList} keyboardShouldPersistTaps="handled">
              {draftCities.map((city) => (
                <View key={`${city.countryCode}:${city.name.toLocaleLowerCase()}`} style={[styles.cityChip, { borderColor: colors.borderSubtle }]}>
                  <View>
                    <Text style={[styles.cityChipName, { color: colors.textPrimary }]}>{city.name}</Text>
                    <Text style={[styles.cityChipCountry, { color: colors.textSecondary }]}>{city.countryCode}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setDraftCities((current) => current.filter(
                      (candidate) =>
                        candidate.name !== city.name || candidate.countryCode !== city.countryCode,
                    ))}
                    accessibilityRole="button"
                    accessibilityLabel={copy.removeCityLabel(city.name)}
                  >
                    <Text style={[styles.cityRemove, { color: colors.danger }]}>{savedCopy.remove}</Text>
                  </TouchableOpacity>
                </View>
              ))}
              {draftCities.length === 0 ? (
                <Text style={[styles.cityEmpty, { color: colors.textSecondary }]}>{copy.noCities}</Text>
              ) : null}
            </ScrollView>

            <View style={styles.cityAddRow}>
              <TextInput
                style={[styles.cityInput, styles.cityNameInput, { borderColor: colors.borderSubtle, color: colors.textPrimary }]}
                placeholder={copy.cityPlaceholder}
                value={newCityName}
                onChangeText={setNewCityName}
                maxLength={120}
                accessibilityLabel={copy.cityNameLabel}
              />
              <TextInput
                style={[styles.cityInput, styles.countryInput, { borderColor: colors.borderSubtle, color: colors.textPrimary }]}
                placeholder="EC"
                value={newCountryCode}
                onChangeText={(value) => setNewCountryCode(value.toUpperCase().slice(0, 2))}
                autoCapitalize="characters"
                maxLength={2}
                accessibilityLabel={copy.countryCodeLabel}
              />
              <TouchableOpacity style={[styles.cityAddButton, { backgroundColor: colors.selected }]} onPress={addDraftCity} accessibilityRole="button" accessibilityLabel={copy.addCityLabel}>
                <Text style={[styles.cityAddButtonText, { color: colors.actionPrimary }]}>{copy.add}</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[
                styles.citySaveButton,
                { backgroundColor: colors.actionPrimary },
                citySubscriptionsMutation.isPending && styles.citySaveButtonDisabled,
              ]}
              disabled={citySubscriptionsMutation.isPending}
              onPress={() => citySubscriptionsMutation.mutate(draftCities)}
              accessibilityRole="button"
              accessibilityLabel={copy.saveCitiesLabel}
              accessibilityState={{ busy: citySubscriptionsMutation.isPending, disabled: citySubscriptionsMutation.isPending }}
            >
              {citySubscriptionsMutation.isPending ? (
                <ActivityIndicator color={colors.actionPrimaryContrast} />
              ) : (
                <Text style={[styles.citySaveButtonText, { color: colors.actionPrimaryContrast }]}>{copy.saveCities}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center'
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  manageCitiesButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  manageCitiesButtonText: {
    fontSize: 13,
    fontWeight: '700'
  },
  manageCitiesButtonDisabled: {
    opacity: 0.5
  },
  createBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6
  },
  createBtnText: {
    fontWeight: '600',
    fontSize: 12
  },
  taxonomyContainer: { paddingHorizontal: 16, paddingBottom: 8 },
  searchContainer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  searchInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  toggleContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 8,
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // Sized to their labels: on narrow screens the second group wraps to its
  // own row instead of cutting the labels off.
  segmentGroup: {
    flexGrow: 1,
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 10,
    overflow: 'hidden',
  },
  segment: {
    flexGrow: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '700',
  },
  viewModeGroup: { flexGrow: 0 },
  viewModeButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  calendarContainer: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 12
  },
  calendarList: {
    flex: 1
  },
  calendarListContent: {
    paddingTop: 12,
    paddingBottom: 24
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 40
  },
  emptyText: {
    fontSize: 14,
    textAlign: 'center'
  },
  emptyCitiesButton: {
    minHeight: 42,
    justifyContent: 'center',
    marginTop: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  emptyCitiesButtonText: {
    fontWeight: '800'
  },
  error: {
    fontSize: 14,
  },
  errorHelper: {
    fontSize: 12,
    marginTop: 6,
    textAlign: 'center'
  },
  retryButton: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12
  },
  retryButtonText: {
    fontWeight: '800'
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.45)'
  },
  cityModal: {
    maxHeight: '82%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 16
  },
  cityModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12
  },
  cityModalTitleGroup: {
    flex: 1
  },
  cityModalTitle: {
    fontSize: 20,
    fontWeight: '800'
  },
  cityModalSubtitle: {
    fontSize: 13,
    marginTop: 4
  },
  cityModalClose: {
    fontWeight: '700',
    paddingVertical: 4
  },
  cityList: {
    maxHeight: 280
  },
  cityChip: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    marginBottom: 8
  },
  cityChipName: {
    fontSize: 15,
    fontWeight: '700'
  },
  cityChipCountry: {
    fontSize: 12,
    marginTop: 2
  },
  cityRemove: {
    fontSize: 13,
    fontWeight: '700'
  },
  cityEmpty: {
    textAlign: 'center',
    paddingVertical: 24
  },
  cityAddRow: {
    flexDirection: 'row',
    gap: 8
  },
  cityInput: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  cityNameInput: {
    flex: 1
  },
  countryInput: {
    width: 58,
    textAlign: 'center'
  },
  cityAddButton: {
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 10,
    paddingHorizontal: 12
  },
  cityAddButtonText: {
    fontWeight: '800'
  },
  citySaveButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  citySaveButtonDisabled: {
    opacity: 0.6
  },
  citySaveButtonText: {
    fontSize: 15,
    fontWeight: '800'
  }
});
