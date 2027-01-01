import { eventExperienceLanguage, savedEventCopy } from '../src/localization/eventExperienceCopy';
import { getAuthSessionVersion } from '../src/api/client';
import { CommunityReferralPanel } from '../src/components/CommunityReferralPanel';
import { FeedbackEntry } from '../src/feedback/FeedbackEntry';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, FlatList, TextInput, Alert, Image, Share, Linking
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { Artists } from '../src/api/artists';
import { Events } from '../src/api/events';
import type { EventRSVPFeedItem, ID, SocialEvent } from '../src/types';
import { useUserSettings } from '../src/providers/UserSettingsProvider';
import {
  getLegacySavedEventCandidate,
  importLegacySavedEvents,
  loadSavedEventSnapshot,
  unsaveEvent,
} from '../src/lib/savedEvents';
import { formatTicketMoney } from '../src/lib/tickets';
import { deviceTimeZone, formatEventMoment, isValidTimeZone } from '../src/lib/time';
import { useAppTheme } from '../src/theme/ThemeProvider';
import { useAuth } from '../src/providers/AuthProvider';
import { canonicalEventUrl, eventShareMessage } from '../src/lib/eventSharing';
import { useAnalytics } from '../src/analytics/AnalyticsProvider';
import { usePartyOwnership } from '../src/hooks/usePartyOwnership';
import { useToast } from '../src/hooks/useToast';
import { Toast } from '../src/components/Toast';
import { ArtistProfilePhotos } from '../src/components/ArtistProfilePhotos';
import { parseSharedPhotoBatch } from '../src/lib/sharedPhotoBatch';
import {
  AccountDeletionRequestError,
  isInAppAccountDeletionEnabled,
  requestAccountDeletion,
} from '../src/api/accountDeletion';

const ACCOUNT_DELETION_URL = 'https://www.tdfrecords.net/cuenta/eliminar';
const TIMEZONE_ERROR = 'No reconocemos esa zona horaria. Ejemplo: America/Guayaquil';
const TIMEZONE_ERROR_EN = 'We don’t recognize that time zone. Example: America/Guayaquil';

export default function UserProfileScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { token, partyId, session } = useAuth();
  const analytics = useAnalytics();
  const ownsParty = usePartyOwnership(partyId);
  const {
    colors,
    preferenceId: themePreferenceId,
    options: themeOptions,
    catalogSource: themeCatalogSource,
    setPreferenceById: setThemePreferenceById,
  } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // As a tab, the tab bar already clears the system navigation area; padding it
  // again leaves an empty band above the tabs.
  const insideTabs = React.useContext(BottomTabBarHeightContext) !== undefined;
  const safeAreaEdges = insideTabs ? TAB_SAFE_AREA_EDGES : STACK_SAFE_AREA_EDGES;
  const {
    loading,
    localeId, locale, currencyId, currency, timezone, countryId, countryCode,
    getCatalogItems,
    setRegionalPreferences,
  } = useUserSettings();
  const savedCopy = savedEventCopy[eventExperienceLanguage(locale)];
  const english = locale.startsWith('en');
  const timezoneErrorText = english ? TIMEZONE_ERROR_EN : TIMEZONE_ERROR;
  const countries = useMemo(() => getCatalogItems('countries'), [getCatalogItems]);
  const localeOptions = useMemo(() => getCatalogItems('locales'), [getCatalogItems]);
  const currencyOptions = useMemo(() => getCatalogItems('currencies'), [getCatalogItems]);
  const toast = useToast();
  const showToast = toast.show;
  const [activeTab, setActiveTab] = useState<'artist' | 'events' | 'saved' | 'activity'>('artist');
  const displayName = session?.displayName ?? null;
  // Photos shared from another app arrive as /userProfile?sharedPhotoBatch=…
  const shareParams = useLocalSearchParams<{ sharedPhotoBatch?: string; sharedPhotoCount?: string }>();
  const sharedBatch = useMemo(
    () => parseSharedPhotoBatch(shareParams.sharedPhotoBatch, shareParams.sharedPhotoCount),
    [shareParams.sharedPhotoBatch, shareParams.sharedPhotoCount],
  );
  const sharedBatchId = sharedBatch?.batchId;
  useEffect(() => {
    if (sharedBatchId) setActiveTab('artist');
  }, [sharedBatchId]);
  const clearSharedBatch = useCallback(() => {
    router.setParams({ sharedPhotoBatch: undefined, sharedPhotoCount: undefined });
  }, [router]);
  const [draftTimezone, setDraftTimezone] = useState(timezone);
  const [timezoneError, setTimezoneError] = useState<string | null>(null);
  const [deletionState, setDeletionState] = useState<'idle' | 'sending' | 'received'>('idle');
  const [draftCountryId, setDraftCountryId] = useState(countryId ?? '');
  const [countrySearch, setCountrySearch] = useState(countryCode ?? '');

  useEffect(() => {
    setDraftTimezone(timezone);
    setTimezoneError(null);
    const selectedCountry = countries.find((country) => country.id === countryId)
      ?? countries.find((country) => country.code === countryCode);
    setDraftCountryId(selectedCountry?.id ?? '');
    setCountrySearch(selectedCountry ? `${selectedCountry.name} · ${selectedCountry.code}` : countryCode ?? '');
  }, [countries, countryCode, countryId, timezone]);

  const countryMatches = useMemo(() => {
    const query = countrySearch.trim().toLocaleLowerCase(locale);
    if (!query || countries.some((country) => country.id === draftCountryId && `${country.name} · ${country.code}`.toLocaleLowerCase(locale) === query)) {
      return [];
    }
    return countries
      .filter((country) => [country.name, country.code, ...country.searchAliases]
        .some((value) => value.toLocaleLowerCase(locale).includes(query)))
      .slice(0, 8);
  }, [countries, countrySearch, draftCountryId, locale]);

  // Query user's artist profile
  const artistQuery = useQuery({
    queryKey: ['user-artist-profile', partyId],
    queryFn: () => Artists.getByParty(partyId as string),
    enabled: Boolean(partyId)
  });

  const eventsQuery = useQuery({
    queryKey: ['upcoming-events'],
    queryFn: () => Events.list({ upcomingOnly: true })
  });

  const savedEventIdsQuery = useQuery({
    queryKey: ['saved-event-ids', partyId],
    queryFn: () => loadSavedEventSnapshot(
      partyId as string,
      () => ownsParty(partyId),
    ),
    enabled: Boolean(partyId),
  });

  const legacySavedEventsQuery = useQuery({
    queryKey: ['legacy-saved-event-candidate', partyId],
    queryFn: getLegacySavedEventCandidate,
    enabled: Boolean(partyId),
  });

  const savedEventIds = useMemo(() => savedEventIdsQuery.data?.ids ?? [], [savedEventIdsQuery.data]);

  const savedEventsQuery = useQuery({
    queryKey: ['saved-events', partyId, savedEventIds],
    enabled: savedEventIds.length > 0,
    queryFn: async () => {
      const settled = await Promise.allSettled(savedEventIds.map((savedEventId) => Events.getById(savedEventId)));
      return { events: settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])), unavailableCount: settled.filter(result => result.status === 'rejected').length };
    }
  });

  const activityQuery = useInfiniteQuery({
    queryKey: ['event-rsvp-feed', partyId],
    queryFn: ({ pageParam }) => Events.listRSVPFeed(partyId as string, pageParam ?? undefined, 10),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(token && partyId && activeTab === 'activity'),
  });

  const rsvpFeedItems = useMemo(
    () => activityQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [activityQuery.data],
  );

  const upcomingEvents = useMemo(() => {
    if (!eventsQuery.data) return [];
    const now = new Date();
    return eventsQuery.data
      .filter(e => new Date(e.startTime) > now)
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
  }, [eventsQuery.data]);

  const savedEvents = useMemo(() => {
    if (!savedEventsQuery.data) return [];
    const order = new Map<string, number>(savedEventIds.map((id, index) => [String(id), index] as const));
    return [...savedEventsQuery.data.events].sort((a, b) => {
      const aOrder = order.get(String(a.id)) ?? Number.MAX_SAFE_INTEGER;
      const bOrder = order.get(String(b.id)) ?? Number.MAX_SAFE_INTEGER;
      return aOrder - bOrder;
    });
  }, [savedEventIds, savedEventsQuery.data]);

  const unsaveMutation = useMutation({
    mutationFn: ({ eventId, ownerPartyId }: { eventId: ID; ownerPartyId: string }) =>
      unsaveEvent(
        ownerPartyId,
        eventId,
        () => ownsParty(ownerPartyId),
      ),
    onSuccess: (_ids, { ownerPartyId }) => {
      qc.invalidateQueries({ queryKey: ['saved-event-ids', ownerPartyId] });
      qc.invalidateQueries({ queryKey: ['saved-events', ownerPartyId] });
    },
    onError: (_error, { ownerPartyId }) => {
      if (!ownsParty(ownerPartyId)) return;
      Alert.alert(
        english ? 'We couldn’t remove the saved event' : 'No pudimos quitar el evento guardado',
        english ? 'Please try again.' : 'Inténtalo de nuevo.',
      );
    }
  });

  const deleteRsvpMutation = useMutation({
    mutationFn: (eventId: ID) => Events.deleteRSVP(eventId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-rsvp-feed', partyId] });
      showToast(locale.startsWith('en') ? 'Your RSVP was removed.' : 'Quitamos tu asistencia.');
    },
    onError: () => Alert.alert(
      locale.startsWith('en') ? 'Could not remove your RSVP' : 'No pudimos quitar tu asistencia',
      locale.startsWith('en') ? 'Please try again.' : 'Inténtalo de nuevo.',
    ),
  });

  // Removing attendance is not undoable from here, so it asks first.
  const confirmDeleteRsvp = useCallback((item: EventRSVPFeedItem) => {
    Alert.alert(
      english ? 'Remove your RSVP?' : '¿Quitar tu asistencia?',
      english
        ? `You will no longer appear as attending ${item.title}.`
        : `Ya no aparecerás como asistente de ${item.title}.`,
      [
        { text: english ? 'Cancel' : 'Cancelar', style: 'cancel' },
        {
          text: english ? 'Remove' : 'Quitar',
          style: 'destructive',
          onPress: () => deleteRsvpMutation.mutate(item.eventId),
        },
      ],
    );
  }, [deleteRsvpMutation, english]);

  const shareRsvpEvent = useCallback(async (item: EventRSVPFeedItem, copyOnly = false) => {
    const url = canonicalEventUrl(String(item.eventId), {
      utm_source: 'tdf_mobile',
      utm_medium: copyOnly ? 'copy' : 'share',
      utm_campaign: 'event_rsvp',
    });
    const method = copyOnly ? 'copy' : 'native';
    analytics.capture('event_share_started', { platform: 'mobile', event_id: String(item.eventId), method, origin: 'profile_feed' });
    try {
      if (copyOnly) {
        await Clipboard.setStringAsync(url);
        analytics.capture('event_link_copied', { platform: 'mobile', event_id: String(item.eventId), method, origin: 'profile_feed' });
        showToast(locale.startsWith('en') ? 'Link copied' : 'Enlace copiado');
        return;
      }
      const result = await Share.share({
        title: item.title,
        message: `${eventShareMessage({
          title: item.title,
          status: item.status,
          start: item.startTime,
          timezone: item.timezone,
          venue: item.venueName ?? item.city,
          locale,
        })}\n${url}`,
      });
      analytics.capture(result.action === Share.dismissedAction ? 'event_share_cancelled' : 'event_share_completed', {
        platform: 'mobile', event_id: String(item.eventId), method, origin: 'profile_feed',
      });
    } catch {
      analytics.capture('event_share_failed', { platform: 'mobile', event_id: String(item.eventId), method, origin: 'profile_feed' });
      Alert.alert(locale.startsWith('en') ? 'Could not share' : 'No pudimos compartir');
    }
  }, [analytics, locale, showToast]);
  const legacyImportMutation = useMutation({
    mutationFn: ({ ownerPartyId }: { ownerPartyId: string }) =>
      importLegacySavedEvents(
        ownerPartyId,
        () => ownsParty(ownerPartyId),
      ),
    onSuccess: (result, { ownerPartyId }) => {
      qc.invalidateQueries({ queryKey: ['legacy-saved-event-candidate'] });
      qc.invalidateQueries({ queryKey: ['saved-event-ids', ownerPartyId] });
      qc.invalidateQueries({ queryKey: ['saved-events', ownerPartyId] });
      if (!ownsParty(ownerPartyId)) return;
      showToast(
        result.pendingCount > 0
          ? (english
            ? `We linked ${result.importedCount} events to this account; ${result.pendingCount} will sync when the connection is back.`
            : `Vinculamos ${result.importedCount} eventos a esta cuenta; ${result.pendingCount} se sincronizarán cuando vuelva la conexión.`)
          : (english
            ? `We linked ${result.acknowledgedCount} saved events to this account.`
            : `Vinculamos ${result.acknowledgedCount} eventos guardados a esta cuenta.`),
        5000,
      );
    },
    onError: (_error, { ownerPartyId }) => {
      if (!ownsParty(ownerPartyId)) return;
      Alert.alert(
        english ? 'We couldn’t import' : 'No pudimos importar',
        english ? 'The earlier data was kept. Check your session and try again.' : 'Los datos anteriores se conservaron. Revisa la sesión y vuelve a intentarlo.',
      );
    },
  });

  const handleLegacyImport = useCallback(() => {
    if (!partyId || !legacySavedEventsQuery.data) return;
    Alert.alert(
      english ? 'Link earlier saved events' : 'Vincular guardados anteriores',
      english
        ? `This device has ${legacySavedEventsQuery.data.count} saved event(s) without an identifiable account. Continue only if they are yours; they will be linked to the current account.`
        : `Este dispositivo tiene ${legacySavedEventsQuery.data.count} evento(s) guardado(s) sin una cuenta identificable. Continúa solo si te pertenecen; se vincularán a la cuenta actual.`,
      [
        { text: savedCopy.cancel, style: 'cancel' },
        {
          text: english ? 'Link to my account' : 'Vincular a mi cuenta',
          onPress: () => legacyImportMutation.mutate({ ownerPartyId: partyId }),
        },
      ],
    );
  }, [english, legacyImportMutation, legacySavedEventsQuery.data, partyId, savedCopy]);

  const handleCreateArtistProfile = useCallback(() => {
    if (!partyId) {
      Alert.alert(savedCopy.signInTitle, english ? 'Sign in to create your artist profile.' : 'Inicia sesión para crear tu perfil de artista.');
      return;
    }
    router.push('/createArtistProfile');
  }, [english, partyId, router, savedCopy]);

  const handleEditArtistProfile = useCallback(() => {
    if (!partyId) {
      Alert.alert(savedCopy.signInTitle, english ? 'Sign in to edit your artist profile.' : 'Inicia sesión para editar tu perfil de artista.');
      return;
    }
    if (artistQuery.data) {
      router.push({ pathname: '/editArtistProfile', params: { artistId: artistQuery.data.id } });
    }
  }, [artistQuery.data, english, partyId, router, savedCopy]);

  const handleEventPress = useCallback((eventId: ID) => {
    router.push({ pathname: '/eventDetail', params: { eventId: String(eventId) } });
  }, [router]);

  const handleUnsaveEvent = useCallback((eventId: ID) => {
    if (!partyId) {
      Alert.alert(savedCopy.signInTitle, english ? 'You need a linked account to change your saved events.' : 'Necesitas una cuenta vinculada para cambiar tus eventos guardados.');
      return;
    }
    unsaveMutation.mutate({ eventId, ownerPartyId: partyId });
  }, [english, partyId, unsaveMutation, savedCopy]);

  const handleSaveRegion = useCallback(() => {
    if (countrySearch.trim() && !draftCountryId) {
      Alert.alert(
        english ? 'Choose a country' : 'Selecciona un país',
        english ? 'Pick a match from the catalog or clear the search to continue without a country.' : 'Elige una coincidencia del catálogo o borra la búsqueda para continuar sin país.',
      );
      return;
    }
    // An unknown zone would later break every date on screen, so it is never saved.
    const nextTimezone = draftTimezone.trim();
    if (!isValidTimeZone(nextTimezone)) {
      setTimezoneError(timezoneErrorText);
      return;
    }
    setTimezoneError(null);
    setRegionalPreferences({ timezone: nextTimezone, countryId: draftCountryId || null });
    showToast(english ? 'We updated your regional preferences.' : 'Actualizamos tus preferencias regionales.');
  }, [countrySearch, draftCountryId, draftTimezone, english, setRegionalPreferences, showToast, timezoneErrorText]);

  const openAccountDeletionPage = useCallback(() => {
    void Linking.openURL(ACCOUNT_DELETION_URL).catch(() => {
      Alert.alert(
        english ? 'We couldn’t open the page' : 'No pudimos abrir la página',
        english ? 'Check your connection and try again.' : 'Comprueba tu conexión e inténtalo otra vez.',
      );
    });
  }, [english]);

  const submitAccountDeletion = useCallback(async () => {
    setDeletionState('sending');
    try {
      await requestAccountDeletion({ partyId, locale });
      setDeletionState('received');
      Alert.alert(
        english ? 'Request received' : 'Solicitud recibida',
        english
          ? 'The team will verify that the account is yours, process the deletion and confirm the result through your account contact. Your account is not deleted yet and you don’t need to send the request again.'
          : 'El equipo verificará que la cuenta es tuya, tramitará la eliminación y te confirmará el resultado por el contacto de tu cuenta. Tu cuenta aún no está eliminada y no necesitas enviar la solicitud otra vez.',
      );
    } catch (error) {
      setDeletionState('idle');
      const reason = error instanceof AccountDeletionRequestError ? error.reason : 'failed';
      if (reason === 'session') {
        Alert.alert(
          english ? 'Sign in again' : 'Vuelve a iniciar sesión',
          english ? 'We couldn’t confirm your session. No request was sent.' : 'No pudimos confirmar tu sesión. No se envió ninguna solicitud.',
        );
        return;
      }
      Alert.alert(
        english ? 'We couldn’t send the request' : 'No pudimos enviar la solicitud',
        english
          ? 'No deletion has been confirmed. Try again or use the account deletion page.'
          : 'No hemos confirmado ninguna eliminación. Inténtalo de nuevo o usa la página de eliminación de cuenta.',
        [
          { text: english ? 'Close' : 'Cerrar', style: 'cancel' },
          { text: english ? 'Open the page' : 'Abrir la página', onPress: openAccountDeletionPage },
        ],
      );
    }
  }, [english, locale, openAccountDeletionPage, partyId]);

  const handleDeleteAccount = useCallback(() => {
    if (!isInAppAccountDeletionEnabled() || !partyId) {
      openAccountDeletionPage();
      return;
    }
    Alert.alert(
      english ? 'Delete your account?' : '¿Eliminar tu cuenta?',
      english
        ? 'You will request deletion of your whole account and your personal data, including the content you posted. The team processes it manually within up to 30 days and keeps only the records the law requires. Once processed, it cannot be undone.'
        : 'Solicitarás eliminar tu cuenta completa y tus datos personales, incluido el contenido que publicaste. El equipo la tramita manualmente en un plazo de hasta 30 días y conserva solo los registros que la ley exige. Una vez tramitada, no se puede deshacer.',
      [
        { text: english ? 'Cancel' : 'Cancelar', style: 'cancel' },
        { text: english ? 'Request deletion' : 'Solicitar eliminación', style: 'destructive', onPress: () => void submitAccountDeletion() },
      ],
    );
  }, [english, openAccountDeletionPage, partyId, submitAccountDeletion]);

  const inAppDeletion = isInAppAccountDeletionEnabled() && Boolean(partyId);
  const headerName = displayName || (english ? 'Your profile' : 'Tu perfil');
  const headerSubtitle = partyId
    ? (english ? 'Signed in' : 'Sesión conectada')
    : (english ? 'Sign in to RSVP and send invitations' : 'Inicia sesión para confirmar asistencia y enviar invitaciones');

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={safeAreaEdges}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.actionPrimary} />
        </View>
      </SafeAreaView>
    );
  }

  const renderEventItem = (item: SocialEvent, isSavedView: boolean) => (
    <View style={styles.eventItem}>
      <TouchableOpacity
        style={styles.eventTapArea}
        onPress={() => handleEventPress(item.id)}
      >
        <View style={styles.eventHeader}>
          <Text style={styles.eventTitle}>{item.title}</Text>
          {item.ticketPrice && (
            <Text style={styles.eventPrice}>{formatTicketMoney(Math.round(item.ticketPrice * 100), item.currency ?? currency, locale)}</Text>
          )}
        </View>
        <Text style={styles.eventDateTime}>
          {formatEventMoment(item.startTime, { locale, eventTimeZone: item.timezone, userTimeZone: timezone })}
        </Text>
        {item.venue && (
          <Text style={styles.eventVenue}>{item.venue.name}</Text>
        )}
      </TouchableOpacity>
      {isSavedView && (
        <View style={styles.savedActionsRow}>
          <TouchableOpacity
            style={[styles.unsaveButton, unsaveMutation.isPending && styles.buttonDisabled]}
            onPress={() => handleUnsaveEvent(item.id)}
            disabled={unsaveMutation.isPending}
          >
            {unsaveMutation.isPending ? (
              <ActivityIndicator size="small" color={colors.textPrimary} />
            ) : (
              <Text style={styles.unsaveButtonText}>{savedCopy.remove}</Text>
            )}
          </TouchableOpacity>
        </View>

      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={safeAreaEdges}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.profileHeader}>
          <View style={styles.avatarPlaceholder}>
            <Text style={styles.avatarInitial}>
              {headerName.charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={styles.profileInfo}>
            <Text style={styles.profileName}>{headerName}</Text>
            <Text style={styles.profileEmail}>{headerSubtitle}</Text>
          </View>
        </View>

        {partyId ? null : (
          <View style={styles.identityCard}>
            <Text style={styles.sectionTitle}>{english ? 'Your account' : 'Tu cuenta'}</Text>
            <Text style={styles.helperText}>
              {english
                ? 'Sign in to RSVP to events, send invitations and share your contact card.'
                : 'Inicia sesión para confirmar asistencia a eventos, enviar invitaciones y compartir tu tarjeta de contacto.'}
            </Text>
          </View>
        )}

        <TouchableOpacity
          style={styles.myTicketsCard}
          onPress={() => router.push('/tickets')}
          accessibilityRole="button"
          accessibilityLabel={english ? 'Open My tickets' : 'Abrir Mis entradas'}
          accessibilityHint={english ? 'Shows your QR codes for event entry' : 'Muestra tus códigos QR para ingresar a eventos'}
        >
          <View style={styles.myTicketsIcon}>
            <MaterialCommunityIcons name="ticket-confirmation" size={25} color={colors.actionPrimary} />
          </View>
          <View style={styles.myTicketsCopy}>
            <Text style={styles.myTicketsTitle}>{english ? 'My tickets' : 'Mis entradas'}</Text>
            <Text style={styles.myTicketsText}>{english ? 'See your purchases and QR codes' : 'Consulta tus compras y códigos QR'}</Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={24} color={colors.textSecondary} />
        </TouchableOpacity>

        {token ? (
          <TouchableOpacity
            style={styles.catalogsCard}
            onPress={() => router.push('/catalogs')}
            accessibilityRole="button"
            accessibilityLabel={english ? 'Open Catalogs admin' : 'Abrir administración de Catálogos'}
            accessibilityHint={english ? 'The server will check your catalog permissions' : 'El servidor comprobará tus permisos de catálogo'}
          >
            <View style={styles.catalogsIcon}>
              <MaterialCommunityIcons name="format-list-bulleted-square" size={25} color={colors.actionPrimary} />
            </View>
            <View style={styles.myTicketsCopy}>
              <Text style={styles.catalogsTitle}>{english ? 'Catalogs' : 'Catálogos'}</Text>
              <Text style={styles.myTicketsText}>{english ? 'View and manage catalogs based on your permissions' : 'Consulta y administra los catálogos según tus permisos'}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={24} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : null}

        <View style={styles.tabContainer}>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'artist' && styles.tabActive]}
            onPress={() => setActiveTab('artist')}
          >
            <Text style={[styles.tabLabel, activeTab === 'artist' && styles.tabLabelActive]}>
              {english ? 'Artist profile' : 'Perfil de artista'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'events' && styles.tabActive]}
            onPress={() => setActiveTab('events')}
          >
            <Text style={[styles.tabLabel, activeTab === 'events' && styles.tabLabelActive]}>
              {english ? 'Events' : 'Eventos'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'saved' && styles.tabActive]}
            onPress={() => setActiveTab('saved')}
          >
            <Text style={[styles.tabLabel, activeTab === 'saved' && styles.tabLabelActive]}>
              {english ? 'Saved' : 'Guardados'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'activity' && styles.tabActive]}
            onPress={() => setActiveTab('activity')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'activity' }}
          >
            <Text style={[styles.tabLabel, activeTab === 'activity' && styles.tabLabelActive]}>
              {locale.startsWith('en') ? 'Activity' : 'Actividad'}
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'activity' && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              {locale.startsWith('en') ? 'RSVP activity' : 'Tu asistencia a eventos'}
            </Text>
            {!token ? (
              <Text style={styles.noDataText}>
                {locale.startsWith('en') ? 'Sign in to see your RSVP activity.' : 'Inicia sesión para ver tu asistencia a eventos.'}
              </Text>
            ) : activityQuery.isLoading ? (
              <ActivityIndicator color={colors.actionPrimary} />
            ) : activityQuery.isError ? (
              <View>
                <Text style={styles.noDataText}>
                  {locale.startsWith('en') ? 'Could not load your activity.' : 'No pudimos cargar tu actividad.'}
                </Text>
                <TouchableOpacity style={styles.activityAction} onPress={() => void activityQuery.refetch()}>
                  <Text style={styles.activityActionText}>{locale.startsWith('en') ? 'Retry' : savedCopy.retry}</Text>
                </TouchableOpacity>
              </View>
            ) : rsvpFeedItems.length === 0 ? (
              <Text style={styles.noDataText}>
                {locale.startsWith('en') ? 'Your visible event RSVPs will appear here.' : 'Aquí aparecerán los eventos a los que confirmaste asistencia o interés.'}
              </Text>
            ) : (
              <>
                {rsvpFeedItems.map((item) => (
                  <View key={String(item.eventId)} style={styles.activityCard}>
                    {item.imageUrl ? (
                      <Image source={{ uri: item.imageUrl }} style={styles.activityImage} accessibilityLabel={item.title} />
                    ) : null}
                    <View style={styles.activityBody}>
                      <Text style={styles.activityKicker}>
                        {item.status === 'GOING'
                          ? Date.parse(item.startTime) < Date.now()
                            ? (locale.startsWith('en') ? 'Marked that they planned to attend' : 'Marcó que asistiría a')
                            : (locale.startsWith('en') ? 'Is going to' : 'Va a')
                          : (locale.startsWith('en') ? 'Interested in' : 'Le interesa')}
                      </Text>
                      <Text style={styles.eventTitle}>{item.title}</Text>
                      <Text style={styles.eventDateTime}>
                        {formatEventMoment(item.startTime, { locale, eventTimeZone: item.timezone, userTimeZone: timezone })}
                      </Text>
                      {item.venueName || item.city ? <Text style={styles.eventVenue}>{item.venueName ?? item.city}</Text> : null}
                      {item.workflowStateCode === 'cancelled' ? (
                        <Text style={styles.cancelledBadge}>{locale.startsWith('en') ? 'Cancelled' : 'Cancelado'}</Text>
                      ) : null}
                      <Text style={styles.activityDate}>
                        {locale.startsWith('en') ? 'Updated' : 'Actualizado'} {new Date(item.actionAt).toLocaleDateString(locale)}
                      </Text>
                      <View style={styles.activityActions}>
                        <TouchableOpacity style={styles.activityAction} onPress={() => handleEventPress(item.eventId)}>
                          <Text style={styles.activityActionText}>{locale.startsWith('en') ? 'Open event' : 'Abrir evento'}</Text>
                        </TouchableOpacity>
                        {item.canShare ? (
                          <TouchableOpacity style={styles.activityAction} onPress={() => void shareRsvpEvent(item)}>
                            <Text style={styles.activityActionText}>{locale.startsWith('en') ? 'Share' : 'Compartir'}</Text>
                          </TouchableOpacity>
                        ) : null}
                        {item.canShare ? (
                          <TouchableOpacity style={styles.activityAction} onPress={() => void shareRsvpEvent(item, true)}>
                            <Text style={styles.activityActionText}>{locale.startsWith('en') ? 'Copy' : 'Copiar'}</Text>
                          </TouchableOpacity>
                        ) : null}
                        {item.canEdit ? (
                          <TouchableOpacity
                            style={styles.activityAction}
                            disabled={deleteRsvpMutation.isPending}
                            onPress={() => confirmDeleteRsvp(item)}
                            accessibilityRole="button"
                          >
                            <Text style={styles.deleteActionText}>{locale.startsWith('en') ? 'Remove RSVP' : 'Quitar asistencia'}</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                  </View>
                ))}
                {activityQuery.hasNextPage ? (
                  <TouchableOpacity
                    style={styles.activityAction}
                    disabled={activityQuery.isFetchingNextPage}
                    onPress={() => void activityQuery.fetchNextPage()}
                  >
                    <Text style={styles.activityActionText}>
                      {activityQuery.isFetchingNextPage
                        ? (locale.startsWith('en') ? 'Loading…' : 'Cargando…')
                        : (locale.startsWith('en') ? 'Load more' : 'Cargar más')}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </>
            )}
          </View>
        )}

        {activeTab === 'artist' && (
          <View style={styles.section}>
            {!partyId ? (
              <Text style={styles.noDataText}>{english ? 'Sign in to link your artist profile.' : 'Inicia sesión para enlazar tu perfil de artista.'}</Text>
            ) : artistQuery.isLoading ? (
              <ActivityIndicator size="large" color={colors.actionPrimary} />
            ) : artistQuery.data ? (
              <>
                <Text style={styles.sectionTitle}>{artistQuery.data.name}</Text>
                {artistQuery.data.bio && (
                  <Text style={styles.sectionContent}>{artistQuery.data.bio}</Text>
                )}
                {artistQuery.data.genres && artistQuery.data.genres.length > 0 && (
                  <View style={styles.genresContainer}>
                    {artistQuery.data.genres.map((genre, idx) => (
                      <View key={idx} style={styles.genreTag}>
                        <Text style={styles.genreText}>{genre}</Text>
                      </View>
                    ))}
                  </View>
                )}
                <TouchableOpacity style={styles.actionButton} onPress={handleEditArtistProfile}>
                  <Text style={styles.actionButtonText}>{english ? 'Edit profile' : 'Editar perfil'}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.noDataText}>{english ? 'You haven’t created an artist profile yet' : 'Aún no has creado un perfil de artista'}</Text>
                <TouchableOpacity style={styles.actionButton} onPress={handleCreateArtistProfile}>
                  <Text style={styles.actionButtonText}>{english ? 'Create artist profile' : 'Crear perfil de artista'}</Text>
                </TouchableOpacity>
              </>
            )}
            {partyId ? (
              <ArtistProfilePhotos
                partyId={String(partyId)}
                token={token}
                english={locale.startsWith('en')}
                sharedBatch={sharedBatch}
                onSharedBatchHandled={clearSharedBatch}
              />
            ) : null}
          </View>
        )}

        {activeTab === 'events' && (
          <View style={styles.section}>
            {eventsQuery.isLoading ? (
              <ActivityIndicator size="large" color={colors.actionPrimary} />
            ) : upcomingEvents.length > 0 ? (
              <>
                <Text style={styles.sectionTitle}>{english ? 'Upcoming events' : 'Próximos eventos'} ({upcomingEvents.length})</Text>
                <FlatList
                  data={upcomingEvents}
                  renderItem={({ item }) => renderEventItem(item, false)}
                  keyExtractor={item => String(item.id)}
                  scrollEnabled={false}
                />
              </>
            ) : (
              <Text style={styles.noDataText}>
                {english
                  ? 'No events available yet. Sign in to RSVP and send invitations.'
                  : 'Aún no hay eventos disponibles. Inicia sesión para confirmar asistencia y enviar invitaciones.'}
              </Text>
            )}
          </View>
        )}

        {activeTab === 'saved' && (
          <View style={styles.section}>
            {savedEventIdsQuery.data && savedEventIdsQuery.data.source !== 'server' ? (
              <Text style={styles.noDataText} accessibilityLiveRegion="polite">{savedCopy.cacheNotice}</Text>
            ) : null}
            {(savedEventsQuery.data?.unavailableCount ?? 0) > 0 ? (
              <Text style={styles.noDataText} accessibilityLiveRegion="polite">{savedCopy.someUnavailable}</Text>
            ) : null}
            {legacySavedEventsQuery.data && (
              <View style={styles.legacyImportCard}>
                <Text style={styles.legacyImportTitle}>{english ? 'Earlier saved events found' : 'Guardados anteriores detectados'}</Text>
                <Text style={styles.legacyImportText}>
                  {english
                    ? 'We don’t know which account created that data. You can explicitly link it to this account if it is yours.'
                    : 'No sabemos qué cuenta creó esos datos. Puedes vincularlos explícitamente a esta cuenta si son tuyos.'}
                </Text>
                <TouchableOpacity
                  style={[styles.actionButton, legacyImportMutation.isPending && styles.buttonDisabled]}
                  onPress={handleLegacyImport}
                  disabled={legacyImportMutation.isPending}
                  accessibilityRole="button"
                  accessibilityLabel={english ? 'Link earlier saved events to this account' : 'Vincular eventos guardados anteriores a esta cuenta'}
                >
                  <Text style={styles.actionButtonText}>
                    {legacyImportMutation.isPending
                      ? (english ? 'Linking…' : 'Vinculando…')
                      : (english ? 'Review and link' : 'Revisar y vincular')}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
            {savedEventIdsQuery.isLoading ? (
              <ActivityIndicator size="large" color={colors.actionPrimary} />
            ) : savedEventIdsQuery.isError ? (
              <>
                <Text style={styles.noDataText} accessibilityLiveRegion="polite">
                  {english ? 'We couldn’t load your saved events.' : 'No pudimos cargar tus eventos guardados.'}
                </Text>
                <TouchableOpacity
                  style={styles.actionButton}
                  onPress={() => void savedEventIdsQuery.refetch()}
                  accessibilityRole="button"
                  accessibilityLabel={savedCopy.retrySavedAccessibility}
                >
                  <Text style={styles.actionButtonText}>{savedCopy.retry}</Text>
                </TouchableOpacity>
              </>
            ) : savedEventIds.length === 0 ? (
              <Text style={styles.noDataText}>{savedCopy.savedEmpty}</Text>
            ) : savedEventsQuery.isLoading ? (
              <ActivityIndicator size="large" color={colors.actionPrimary} />
            ) : savedEvents.length > 0 ? (
              <>
                <Text style={styles.sectionTitle}>{english ? 'Saved events' : 'Eventos guardados'} ({savedEvents.length})</Text>
                <FlatList
                  data={savedEvents}
                  renderItem={({ item }) => renderEventItem(item, true)}
                  keyExtractor={(item) => String(item.id)}
                  scrollEnabled={false}
                />
              </>
            ) : (
              <Text style={styles.noDataText}>
                {english
                  ? 'We couldn’t load your saved events. Open an event and save it again.'
                  : 'No pudimos cargar tus eventos guardados. Abre un evento y vuelve a guardarlo.'}
              </Text>
            )}
          </View>
        )}
        {/* Preferences sit below the member's own content: they are set once, not visited daily. */}
        <View style={[styles.identityCard, styles.preferencesCard]}>
          <Text style={styles.sectionTitle}>{english ? 'Language and region' : 'Idioma y región'}</Text>
          <Text style={styles.helperText}>{english ? 'Appearance' : 'Apariencia'}</Text>
          <View style={styles.optionRow} accessibilityRole="radiogroup">
            {themeOptions.map((option) => (
              <TouchableOpacity
                key={option.id}
                style={[styles.optionButton, themePreferenceId === option.id && styles.optionButtonActive]}
                onPress={() => setThemePreferenceById(option.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: themePreferenceId === option.id }}
                accessibilityLabel={`${english ? 'Appearance' : 'Apariencia'}: ${option.label}`}
              >
                <Text style={[styles.optionButtonText, themePreferenceId === option.id && styles.optionButtonTextActive]}>
                  {option.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {themeCatalogSource === 'emergency' && (
            <Text style={styles.helperText}>{english ? 'Using fallback appearance options until sync.' : 'Usando opciones de apariencia de emergencia hasta sincronizar.'}</Text>
          )}
          <Text style={styles.helperText}>{english ? 'Language' : 'Idioma'}</Text>
          <View style={styles.optionRow}>
            {localeOptions.map((option) => (
              <TouchableOpacity key={option.id} style={[styles.optionButton, localeId === option.id && styles.optionButtonActive]} onPress={() => setRegionalPreferences({ localeId: option.id })}>
                <Text style={[styles.optionButtonText, localeId === option.id && styles.optionButtonTextActive]}>{option.name}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.helperText}>{english ? 'Preferred currency' : 'Moneda preferida'}</Text>
          <View style={styles.optionRow}>
            {currencyOptions.map((option) => (
              <TouchableOpacity key={option.id} style={[styles.optionButton, currencyId === option.id && styles.optionButtonActive]} onPress={() => setRegionalPreferences({ currencyId: option.id })}>
                <Text style={[styles.optionButtonText, currencyId === option.id && styles.optionButtonTextActive]}>{option.name} · {option.code}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.helperText}>{english ? 'Time zone' : 'Zona horaria'}</Text>
          <TextInput
            placeholder="America/Guayaquil"
            placeholderTextColor={colors.textSecondary}
            value={draftTimezone}
            onChangeText={(value) => { setDraftTimezone(value); setTimezoneError(null); }}
            onBlur={() => setTimezoneError(isValidTimeZone(draftTimezone) ? null : timezoneErrorText)}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={english ? 'Time zone' : 'Zona horaria'}
            accessibilityHint={english ? 'For example America/Guayaquil' : 'Por ejemplo America/Guayaquil'}
            style={[styles.input, timezoneError ? styles.inputError : null]}
          />
          {timezoneError ? <Text style={styles.fieldError} accessibilityRole="alert">{timezoneError}</Text> : null}
          <TouchableOpacity
            style={styles.optionButton}
            onPress={() => { setDraftTimezone(deviceTimeZone()); setTimezoneError(null); }}
            accessibilityRole="button"
          >
            <Text style={styles.optionButtonText}>{english ? 'Use this phone’s time zone' : 'Usar la zona de este teléfono'}</Text>
          </TouchableOpacity>
          <TextInput
            placeholder={english ? 'Search country (optional)' : 'Buscar país (opcional)'}
            placeholderTextColor={colors.textSecondary}
            value={countrySearch}
            onChangeText={(value) => {
              setCountrySearch(value);
              setDraftCountryId('');
            }}
            autoCapitalize="words"
            accessibilityLabel={english ? 'Search country' : 'Buscar país'}
            style={styles.input}
          />
          {countryMatches.length > 0 && (
            <View style={styles.optionRow} accessibilityRole="radiogroup">
              {countryMatches.map((country) => (
                <TouchableOpacity
                  key={country.id}
                  style={[styles.optionButton, draftCountryId === country.id && styles.optionButtonActive]}
                  onPress={() => {
                    setDraftCountryId(country.id);
                    setCountrySearch(`${country.name} · ${country.code}`);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: draftCountryId === country.id }}
                  accessibilityLabel={`${country.name}, ${country.code}`}
                >
                  <Text style={[styles.optionButtonText, draftCountryId === country.id && styles.optionButtonTextActive]}>
                    {country.name} · {country.code}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          {draftCountryId.length > 0 && (
            <TouchableOpacity
              style={styles.optionButton}
              onPress={() => {
                setDraftCountryId('');
                setCountrySearch('');
              }}
              accessibilityRole="button"
              accessibilityLabel={english ? 'Clear selected country' : 'Quitar país seleccionado'}
            >
              <Text style={styles.optionButtonText}>{english ? 'No country' : 'Sin país'}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.saveButton} onPress={handleSaveRegion}><Text style={styles.saveButtonText}>{english ? 'Save preferences' : 'Guardar preferencias'}</Text></TouchableOpacity>
        </View>

      <FeedbackEntry />
        {token ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{english ? 'Account' : 'Cuenta'}</Text>
            {partyId && <CommunityReferralPanel key={`${partyId}-${getAuthSessionVersion()}`} partyId={partyId} token={token} />}
            <TouchableOpacity
              style={styles.accountRow}
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/auth', params: { confirmSignOut: '1' } })}
            >
              <Text style={styles.accountRowText}>{english ? 'Sign out' : 'Cerrar sesión'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.accountRow}
              accessibilityRole={inAppDeletion ? 'button' : 'link'}
              accessibilityHint={inAppDeletion
                ? (english ? 'Asks for confirmation before sending the deletion request' : 'Pide confirmación antes de enviar la solicitud de eliminación')
                : (english ? 'Opens the account deletion page in the browser' : 'Abre la página de eliminación de cuenta en el navegador')}
              accessibilityState={{ disabled: deletionState !== 'idle', busy: deletionState === 'sending' }}
              disabled={deletionState !== 'idle'}
              onPress={handleDeleteAccount}
            >
              <Text style={[styles.accountRowText, styles.accountRowDanger]}>
                {deletionState === 'sending'
                  ? (english ? 'Sending request…' : 'Enviando solicitud…')
                  : (english ? 'Delete my account' : 'Eliminar mi cuenta')}
              </Text>
            </TouchableOpacity>
            {deletionState === 'received' ? (
              <Text style={styles.helperText} accessibilityLiveRegion="polite">
                {english
                  ? 'We received your deletion request. We’ll confirm the result through your account contact.'
                  : 'Recibimos tu solicitud de eliminación. Te confirmaremos el resultado por el contacto de tu cuenta.'}
              </Text>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
      <Toast opacity={toast.opacity} message={toast.message} />
    </SafeAreaView>
  );
}

const TAB_SAFE_AREA_EDGES = ['top', 'left', 'right'] as const;
const STACK_SAFE_AREA_EDGES = ['top', 'left', 'right', 'bottom'] as const;

type ProfileColors = ReturnType<typeof useAppTheme>['colors'];

const createStyles = (c: ProfileColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.canvas },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { paddingHorizontal: 16, paddingVertical: 16, paddingBottom: 24 },
  profileHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 20, backgroundColor: c.surface, padding: 16, borderRadius: 8 },
  avatarPlaceholder: { width: 60, height: 60, borderRadius: 30, backgroundColor: c.actionPrimary, justifyContent: 'center', alignItems: 'center', marginRight: 16 },
  avatarInitial: { fontSize: 24, fontWeight: '700', color: c.actionPrimaryContrast },
  profileInfo: { flex: 1 },
  profileName: { fontSize: 18, fontWeight: '700', color: c.textPrimary, marginBottom: 4 },
  profileEmail: { fontSize: 13, color: c.textSecondary },
  identityCard: { backgroundColor: c.surface, borderRadius: 8, padding: 16, borderWidth: 1, borderColor: c.borderSubtle, marginBottom: 16, gap: 10 },
  preferencesCard: { marginTop: 16 },
  myTicketsCard: { minHeight: 72, backgroundColor: c.surface, borderRadius: 14, padding: 13, borderWidth: 1, borderColor: c.borderSubtle, marginBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  catalogsCard: { minHeight: 72, backgroundColor: c.surface, borderRadius: 14, padding: 13, borderWidth: 1, borderColor: c.borderSubtle, marginBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  myTicketsIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: c.selected, alignItems: 'center', justifyContent: 'center' },
  catalogsIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: c.selected, alignItems: 'center', justifyContent: 'center' },
  myTicketsCopy: { flex: 1, gap: 2 },
  myTicketsTitle: { color: c.textPrimary, fontSize: 15, fontWeight: '800' },
  catalogsTitle: { color: c.textPrimary, fontSize: 15, fontWeight: '800' },
  myTicketsText: { color: c.textSecondary, fontSize: 12 },
  input: { color: c.textPrimary, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 8, padding: 10 },
  inputError: { borderColor: c.danger },
  fieldError: { color: c.danger, fontSize: 13, lineHeight: 18 },
  identityActions: { flexDirection: 'row', gap: 8 },
  saveButton: { backgroundColor: c.actionPrimary, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8, alignItems: 'center' },
  saveButtonText: { color: c.actionPrimaryContrast, fontWeight: '700' },
  clearButton: { backgroundColor: c.surfaceMuted, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8, alignItems: 'center' },
  clearButtonText: { color: c.textPrimary, fontWeight: '700' },
  helperText: { fontSize: 12, color: c.textSecondary },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  optionButton: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 12 },
  optionButtonActive: { backgroundColor: c.actionPrimary, borderColor: c.actionPrimary },
  optionButtonText: { color: c.textPrimary, fontWeight: '700', fontSize: 12 },
  optionButtonTextActive: { color: c.actionPrimaryContrast },
  tabContainer: { flexDirection: 'row', gap: 8, marginBottom: 16, borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  tab: { flex: 1, paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: c.actionPrimary },
  tabLabel: { fontSize: 13, fontWeight: '600', color: c.textSecondary, textAlign: 'center' },
  tabLabelActive: { color: c.actionPrimary },
  activityCard: { overflow: 'hidden', borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 12, backgroundColor: c.surface, marginBottom: 12 },
  activityImage: { width: '100%', height: 150, backgroundColor: c.surfaceMuted },
  activityBody: { padding: 14, gap: 5 },
  activityKicker: { color: c.actionPrimary, fontSize: 12, fontWeight: '800', textTransform: 'uppercase' },
  activityDate: { color: c.textSecondary, fontSize: 12 },
  cancelledBadge: { alignSelf: 'flex-start', color: c.danger, backgroundColor: c.dangerSurface, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, fontWeight: '800' },
  activityActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  activityAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 8 },
  activityActionText: { color: c.actionPrimary, fontWeight: '700' },
  deleteActionText: { color: c.danger, fontWeight: '700' },
  section: { backgroundColor: c.surface, borderRadius: 8, padding: 16, borderWidth: 1, borderColor: c.borderSubtle },
  legacyImportCard: { backgroundColor: c.warningSurface, borderColor: c.warningBorder, borderWidth: 1, borderRadius: 8, padding: 12, marginBottom: 16 },
  legacyImportTitle: { color: c.textPrimary, fontSize: 14, fontWeight: '700', marginBottom: 6 },
  legacyImportText: { color: c.textPrimary, fontSize: 12, lineHeight: 18 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: c.textPrimary, marginBottom: 12 },
  accountRow: { minHeight: 48, justifyContent: 'center' },
  accountRowText: { fontSize: 16, color: c.textPrimary },
  accountRowDanger: { color: c.danger },
  sectionContent: { fontSize: 13, lineHeight: 20, color: c.textSecondary, marginBottom: 12 },
  genresContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  genreTag: { backgroundColor: c.selected, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16 },
  genreText: { fontSize: 12, fontWeight: '600', color: c.actionPrimary },
  actionButton: { backgroundColor: c.actionPrimary, paddingVertical: 12, borderRadius: 8, alignItems: 'center', marginTop: 12 },
  actionButtonText: { color: c.actionPrimaryContrast, fontSize: 14, fontWeight: '700' },
  noDataText: { fontSize: 13, color: c.textSecondary, textAlign: 'center', paddingVertical: 24 },
  eventItem: { backgroundColor: c.surfaceMuted, borderRadius: 6, marginBottom: 8, borderLeftWidth: 4, borderLeftColor: c.actionPrimary },
  eventTapArea: { padding: 12 },
  eventHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 },
  eventTitle: { fontSize: 13, fontWeight: '600', color: c.textPrimary, flex: 1 },
  eventPrice: { fontSize: 12, fontWeight: '700', color: c.actionPrimary, marginLeft: 8 },
  eventDateTime: { fontSize: 12, color: c.textSecondary, marginBottom: 4 },
  eventVenue: { fontSize: 12, color: c.textSecondary },
  savedActionsRow: { marginTop: 10, flexDirection: 'row', justifyContent: 'flex-end' },
  unsaveButton: { backgroundColor: c.surfaceMuted, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 6 },
  unsaveButtonText: { fontSize: 12, color: c.textPrimary, fontWeight: '700' },
  buttonDisabled: { opacity: 0.6 }
});
