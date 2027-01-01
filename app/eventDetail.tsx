import { eventExperienceLanguage, eventMomentCopy, savedEventCopy } from '../src/localization/eventExperienceCopy';
import { InteractionBar } from '../src/features/interactions/InteractionBar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Image,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Modal,
  Linking,
  TextInput,
  AppState,
  Share,
  Switch,
  Platform,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import { Image as ExpoImage } from 'expo-image';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { Events } from '../src/api/events';
import { captureAuthSession, describeApiError, getAuthSessionVersion } from '../src/api/client';
import { Artists } from '../src/api/artists';
import { connectWithParty } from '../src/api/socialConnect';
import { resolveSocialMode, socialModeQueryKey, socialV2QueryRoot } from '../src/api/socialV2';
import { EventLiveBroadcastCard } from '../src/components/EventLiveBroadcastCard';
import { EventMomentCard } from '../src/components/EventMomentCard';
import { TicketPurchaseCard } from '../src/components/tickets/TicketPurchaseCard';
import { EventQrScanEntry } from '../src/components/events/EventQrScanEntry';
import { ExperienceReviews } from '../src/components/reviews/ExperienceReviews';
import { PartySelector, type PartySelectorOption } from '../src/components/PartySelector';
import { formatTicketMoney, isEventTicketPurchaseEligible } from '../src/lib/tickets';
import {
  buildMomentActor,
  countMomentReactions,
  listFeaturedMoments,
} from '../src/lib/eventMoments';
import { countLiveBroadcasts } from '../src/lib/liveBroadcasts';
import { MomentAudioSelectionError, selectMomentAudio } from '../src/lib/momentAudio';
import {
  MAX_MOMENT_MEDIA_SELECTION,
  prepareMomentMediaForUpload,
  type DraftMomentMedia,
} from '../src/lib/momentMedia';
import {
  endLiveBroadcastSession,
  heartbeatLiveBroadcastSession,
  listLiveBroadcastFeed,
  startLiveBroadcastSession,
} from '../src/lib/liveBroadcastsRepository';
import {
  RTCView,
  startWhipBroadcastPublisher,
  type LiveBroadcastPublisherSession,
} from '../src/lib/liveBroadcastPublishing';
import {
  addMomentFeedComment,
  createMomentFeedItem,
  listMomentFeed,
  toggleMomentFeedReaction,
} from '../src/lib/eventMomentsRepository';
import { normalizeRouteParam } from '../src/lib/routeParams';
import { formatEventMoment, resolveEventTimeZone } from '../src/lib/time';
import { canonicalEventUrl, eventShareMessage } from '../src/lib/eventSharing';
import { clearEventRsvpIntent, readEventRsvpIntent, saveEventRsvpIntent } from '../src/lib/eventRsvpIntent';
import { useAuth } from '../src/providers/AuthProvider';
import { useAnalytics } from '../src/analytics/AnalyticsProvider';
import { useUserSettings } from '../src/providers/UserSettingsProvider';
import { loadSavedEventSnapshot, toggleSavedEvent } from '../src/lib/savedEvents';
import { ScreenErrorBoundary } from '../src/components/ScreenErrorBoundary';
import { useAppTheme } from '../src/theme/ThemeProvider';
import { recordFirstValueCompletion } from '../src/lib/firstValueCompletion';
import { recordMomentReactionFirstValue } from '../src/lib/momentReactionFirstValue';
import { usePartyOwnership } from '../src/hooks/usePartyOwnership';
import { useToast } from '../src/hooks/useToast';
import { Toast } from '../src/components/Toast';
import type {
  EventLiveBroadcast,
  EventLiveBroadcastQuality,
  EventInvitationStatus,
  EventMoment,
  EventMomentMedia,
  EventMomentReactionOption,
  ID,
  RSVPStatus,
} from '../src/types';

type EventDetailTab = 'details' | 'moments' | 'live';
type MomentAuthorSelection = { moment: EventMoment; epoch: number; hasOwnership: () => boolean };
type MomentSubmission = {
  caption: string;
  media: DraftMomentMedia[];
  optimisticIds: string[];
  eventId: ID;
  actor: ReturnType<typeof buildMomentActor>;
  preferRemote: boolean;
  queryKey: readonly unknown[];
  stillOwns: () => boolean;
};
type MomentPublishSuccess = {
  index: number;
  status: 'fulfilled';
  moment: EventMoment;
  source: 'remote' | 'local';
  notices: string[];
};
type MomentPublishFailure = {
  index: number;
  status: 'rejected';
  message: string;
};
type MomentPublishOutcome = MomentPublishSuccess | MomentPublishFailure;
type MomentPublishFeedback = {
  tone: 'success' | 'warning';
  text: string;
};
type ActiveLiveBroadcastRecord = {
  eventId: string;
  broadcastId: string;
  broadcasterPartyId?: string | null;
  preferRemote: boolean;
};
type CloseLiveBroadcastOptions = {
  updateState?: boolean;
};
const LIVE_QUALITY_OPTIONS: EventLiveBroadcastQuality[] = ['auto', '720p', '480p'];
const MOMENT_UPLOAD_CONCURRENCY = 2;

const createOptimisticMomentId = (): string =>
  `pending-moment-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const parsePositivePartyId = (value: string | null | undefined): number | null => {
  if (!value || !/^\d+$/.test(value.trim())) return null;
  const parsed = Number.parseInt(value.trim(), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

export default function EventDetailScreen() {
  const { eventId } = useLocalSearchParams<{ eventId?: string | string[] }>();
  return <EventDetailContent key={normalizeRouteParam(eventId) ?? 'missing'} />;
}

function EventDetailContent() {
  const params = useLocalSearchParams<{
    eventId?: string | string[];
    utm_source?: string | string[];
    utm_campaign?: string | string[];
    created?: string | string[];
  }>();
  const rawEventId = params.eventId;
  const router = useRouter();
  const qc = useQueryClient();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const analytics = useAnalytics();
  const eventId = normalizeRouteParam(rawEventId);
  const { token, partyId: normalizedPartyId, session } = useAuth();
  const { locale, timezone, currency, showEventRsvpsOnProfile, getCatalogItems } = useUserSettings();
  const savedCopy = savedEventCopy[eventExperienceLanguage(locale)];
  const english = locale.toLowerCase().startsWith('en');
  const displayName = session?.displayName ?? null;
  const reactionOptions = useMemo<EventMomentReactionOption[]>(
    () => getCatalogItems('reaction-types').flatMap((item) => {
      const emoji = item.displaySymbol?.trim();
      return emoji ? [{
        id: item.id,
        code: item.code,
        label: item.name,
        nameEs: item.nameEs,
        nameEn: item.nameEn,
        emoji,
      }] : [];
    }),
    [getCatalogItems],
  );
  const displayCurrency = currency || process.env.EXPO_PUBLIC_DEFAULT_CURRENCY || 'USD';
  const currentActor = useMemo(
    () => buildMomentActor({ partyId: normalizedPartyId, displayName }),
    [displayName, normalizedPartyId],
  );
  const shouldPreferRemoteMoments = Boolean(token?.trim());
  const shouldPreferRemoteBroadcasts = Boolean(token?.trim());
  const ownsParty = usePartyOwnership(normalizedPartyId);
  const momentSessionVersion = getAuthSessionVersion();
  const stillOwnsMoments = useCallback(() => getAuthSessionVersion() === momentSessionVersion
    && (!shouldPreferRemoteMoments || ownsParty(normalizedPartyId)),
  [momentSessionVersion, normalizedPartyId, ownsParty, shouldPreferRemoteMoments]);
  const publisherSessionRef = useRef<LiveBroadcastPublisherSession | null>(null);
  const activeLiveBroadcastRef = useRef<ActiveLiveBroadcastRecord | null>(null);

  const toast = useToast();
  const showToast = toast.show;
  // Arriving from "Crear evento": confirm the creation here, without a blocking dialog.
  const createdParam = Array.isArray(params.created) ? params.created[0] : params.created;
  const createdToastShown = useRef(false);
  useEffect(() => {
    if (createdParam !== '1' || createdToastShown.current) return;
    createdToastShown.current = true;
    showToast(english ? 'Event created' : 'Evento creado');
  }, [createdParam, english, showToast]);
  const [activeTab, setActiveTab] = useState<EventDetailTab>('details');
  const [showBroadcastStudio, setShowBroadcastStudio] = useState(false);
  const [rsvpStatus, setRsvpStatus] = useState<RSVPStatus>('NONE');
  const [showRsvpOnProfile, setShowRsvpOnProfile] = useState(true);
  const resumedRsvpNonce = useRef<string | null>(null);
  const sharedEventViewTracked = useRef(false);
  const sharedRsvpConversionCaptured = useRef(false);
  const rsvpMutationLock = useRef(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [invitee, setInvitee] = useState<PartySelectorOption | null>(null);
  const [inviteMessage, setInviteMessage] = useState('');
  const [showMomentComposer, setShowMomentComposer] = useState(false);
  const [momentCaption, setMomentCaption] = useState('');
  const [momentMedia, setMomentMedia] = useState<DraftMomentMedia[]>([]);
  const momentPickerEpoch = useRef(0);
  const closeMomentComposer = useCallback(() => {
    momentPickerEpoch.current += 1;
    setShowMomentComposer(false);
  }, []);
  const extendedMomentsQuery = useQuery({
    queryKey: ['event-moment-capability', normalizedPartyId, momentSessionVersion],
    queryFn: () => Events.supportsExtendedMoments(),
    enabled: Boolean(token && normalizedPartyId),
    retry: false,
  });
  const canPublishText = shouldPreferRemoteMoments && extendedMomentsQuery.data === true;
  const audioCopy = eventMomentCopy[eventExperienceLanguage(locale)];
  const hasMomentContent = momentMedia.length > 0 || (canPublishText && momentCaption.trim().length > 0);
  const [pendingMoments, setPendingMoments] = useState<EventMoment[]>([]);
  const [previewMedia, setPreviewMedia] = useState<EventMomentMedia | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [momentPublishFeedback, setMomentPublishFeedback] = useState<MomentPublishFeedback | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [editingMoment, setEditingMoment] = useState<MomentAuthorSelection | null>(null);
  const [deletingMoment, setDeletingMoment] = useState<MomentAuthorSelection | null>(null);
  const [editedCaption, setEditedCaption] = useState('');
  const [authorActionError, setAuthorActionError] = useState('');
  const [authorActionPending, setAuthorActionPending] = useState(false);
  const authorActionMounted = useRef(true);
  const authorActionLock = useRef<symbol | null>(null);
  const authorActionEpoch = useRef(0);
  useEffect(() => {
    authorActionMounted.current = true;
    return () => { authorActionMounted.current = false; authorActionEpoch.current += 1; };
  }, []);
  useEffect(() => {
    authorActionEpoch.current += 1;
    authorActionLock.current = null;
    setEditingMoment(null); setDeletingMoment(null); setEditedCaption(''); setAuthorActionError(''); setAuthorActionPending(false);
  }, [eventId, normalizedPartyId, momentSessionVersion]);
  const activeEdit = canPublishText && editingMoment?.hasOwnership()
    && editingMoment.epoch === authorActionEpoch.current ? editingMoment : null;
  const activeDelete = canPublishText && deletingMoment?.hasOwnership()
    && deletingMoment.epoch === authorActionEpoch.current ? deletingMoment : null;
  const [selectedLiveArtistId, setSelectedLiveArtistId] = useState<string | null>(null);
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastDescription, setBroadcastDescription] = useState('');
  const [broadcastQuality, setBroadcastQuality] = useState<EventLiveBroadcastQuality>('auto');
  const [activeBroadcastId, setActiveBroadcastId] = useState<string | null>(null);
  const [livePreviewUrl, setLivePreviewUrl] = useState<string | null>(null);

  const { data: event, isLoading, isError, refetch: refetchEvent } = useQuery({
    queryKey: ['event', eventId, token ? 'authenticated' : 'public'],
    queryFn: () => token ? Events.getById(eventId as ID) : Events.getPublicById(eventId as ID),
    enabled: Boolean(eventId),
  });
  // The existing durable media endpoint creates public URLs and rejects
  // private/unlisted events. Do not invite a private-event audio upload.
  const canPickAudio = canPublishText && Platform.OS !== 'web' && event?.isPublic === true && event.publicListable === true;

  const rsvpQuery = useQuery({
    queryKey: ['event-rsvps', normalizedPartyId ?? 'anonymous', eventId],
    queryFn: () => Events.getMyRSVP(eventId as ID),
    enabled: Boolean(eventId && token && activeTab === 'details'),
  });

  const rsvpSummaryQuery = useQuery({
    queryKey: ['event-rsvp-summary', eventId],
    queryFn: () => Events.getRSVPSummary(eventId as ID),
    enabled: Boolean(eventId && token && activeTab === 'details'),
  });

  const invitationsQuery = useQuery({
    queryKey: ['event-invitations', eventId],
    queryFn: () => Events.getInvitations(eventId as ID),
    enabled: Boolean(eventId && showInviteModal),
  });

  const savedEventIdsQuery = useQuery({
    queryKey: ['saved-event-ids', normalizedPartyId],
    queryFn: () => loadSavedEventSnapshot(
      normalizedPartyId as string,
      () => ownsParty(normalizedPartyId),
    ),
    enabled: Boolean(normalizedPartyId),
  });

  const ticketTiersQuery = useQuery({
    queryKey: ['event-ticket-tiers', eventId],
    queryFn: () => Events.listTicketTiers(eventId as ID),
    enabled: Boolean(eventId && token),
  });

  const momentsQueryKey = useMemo(
    () => ['event-moments', eventId, currentActor.actorKey, shouldPreferRemoteMoments ? 'remote' : 'local'] as const,
    [eventId, currentActor.actorKey, shouldPreferRemoteMoments],
  );

  const momentsQuery = useQuery({
    queryKey: momentsQueryKey,
    queryFn: () => listMomentFeed(eventId as ID, { preferRemote: shouldPreferRemoteMoments, storageScope: currentActor.actorKey }),
    enabled: Boolean(eventId && activeTab === 'moments'),
  });

  const liveBroadcastsQuery = useQuery({
    queryKey: ['event-live-broadcasts', eventId, shouldPreferRemoteBroadcasts ? 'remote' : 'local'],
    queryFn: () => listLiveBroadcastFeed(eventId as ID, { preferRemote: shouldPreferRemoteBroadcasts }),
    enabled: Boolean(eventId && activeTab === 'live'),
  });

  const followedLiveArtistIdsQuery = useQuery({
    queryKey: [
      'event-live-followed-artists',
      eventId,
      currentActor.partyId,
      event?.artists?.map((artist) => String(artist.id)).join(',') ?? '',
    ],
    queryFn: async () => {
      const partyId = currentActor.partyId;
      const artists = event?.artists ?? [];
      if (!partyId || artists.length === 0) return [];

      const settled = await Promise.allSettled(
        artists.map(async (artist) => {
          const followers = await Artists.listFollowers(artist.id);
          const isFollower = followers.some(
            (follower) => follower.followerPartyId.trim() === partyId,
          );
          return isFollower ? String(artist.id) : null;
        }),
      );

      return settled
        .map((result) => (result.status === 'fulfilled' ? result.value : null))
        .filter((artistId): artistId is string => Boolean(artistId));
    },
    enabled: Boolean(activeTab === 'live' && eventId && currentActor.partyId && event?.artists?.length),
  });

  const featuredMoments = useMemo(
    () => listFeaturedMoments(momentsQuery.data ?? [], 3),
    [momentsQuery.data],
  );
  const displayedMoments = useMemo(() => {
    const pendingIds = new Set(pendingMoments.map((moment) => moment.id));
    return [
      ...pendingMoments,
      ...(momentsQuery.data ?? []).filter((moment) => !pendingIds.has(moment.id)),
    ];
  }, [momentsQuery.data, pendingMoments]);
  const pendingMomentIds = useMemo(
    () => new Set(pendingMoments.map((moment) => moment.id)),
    [pendingMoments],
  );
  const featuredMomentIds = useMemo(
    () => new Set(featuredMoments.map((moment) => moment.id)),
    [featuredMoments],
  );
  const eventArtists = useMemo(() => event?.artists ?? [], [event?.artists]);
  const followedLiveArtistIds = useMemo(
    () => new Set(followedLiveArtistIdsQuery.data ?? []),
    [followedLiveArtistIdsQuery.data],
  );
  const followedLiveArtists = useMemo(
    () => eventArtists.filter((artist) => followedLiveArtistIds.has(String(artist.id))),
    [eventArtists, followedLiveArtistIds],
  );
  const selectedLiveArtist = useMemo(
    () =>
      followedLiveArtists.find((artist) => String(artist.id) === selectedLiveArtistId) ??
      followedLiveArtists[0] ??
      null,
    [followedLiveArtists, selectedLiveArtistId],
  );
  const externalTicketSources = useMemo(
    () =>
      (event?.sources ?? []).filter(
        (source) =>
          Boolean(source.url)
          && !['cancelled', 'canceled', 'completed', 'missing', 'removed'].includes(
            source.status.trim().toLowerCase(),
          ),
      ),
    [event?.sources],
  );

  const handleShareEvent = useCallback(async (
    mode: 'native' | 'copy',
    status: RSVPStatus = rsvpStatus,
  ) => {
    if (!eventId || !event) return;
    if (!event.isPublic || !event.publicListable) {
      Alert.alert(
        locale.toLowerCase().startsWith('en') ? 'Sharing unavailable' : 'No se puede compartir',
        locale.toLowerCase().startsWith('en') ? 'This event does not have a public share link.' : 'Este evento no tiene un enlace público para compartir.',
      );
      return;
    }
    try {
      const url = canonicalEventUrl(eventId, {
        utm_source: 'tdf_mobile',
        utm_medium: mode === 'copy' ? 'copy' : 'share',
        utm_campaign: 'event_rsvp',
      });
      const message = eventShareMessage({
        title: event.title,
        status: status === 'GOING' || status === 'INTERESTED' ? status : null,
        start: event.startTime,
        timezone: resolveEventTimeZone(event.timezone, timezone),
        venue: event.venue?.name ?? null,
        locale,
      });
      analytics.capture('event_share_started', {
        platform: 'mobile', event_id: eventId, method: mode,
      });
      if (mode === 'copy') {
        await Clipboard.setStringAsync(url);
        analytics.capture('event_link_copied', { platform: 'mobile', event_id: eventId, method: 'copy' });
        showToast(locale.toLowerCase().startsWith('en') ? 'Link copied' : 'Enlace copiado');
        return;
      }
      const result = await Share.share({
        title: event.title,
        message: `${message}\n${url}`,
        ...(Platform.OS === 'ios' ? { url } : {}),
      });
      analytics.capture(
        result.action === Share.dismissedAction ? 'event_share_cancelled' : 'event_share_completed',
        { platform: 'mobile', event_id: eventId, method: 'native' },
      );
    } catch (error) {
      analytics.capture('event_share_failed', { platform: 'mobile', event_id: eventId, method: mode });
      Alert.alert(
        locale.toLowerCase().startsWith('en') ? 'Could not share' : 'No pudimos compartir',
        error instanceof Error ? error.message : (locale.toLowerCase().startsWith('en') ? 'Try again.' : 'Inténtalo nuevamente.'),
      );
    }
  }, [analytics, event, eventId, locale, rsvpStatus, showToast, timezone]);

  useEffect(() => {
    const source = Array.isArray(params.utm_source) ? params.utm_source[0] : params.utm_source;
    const campaign = Array.isArray(params.utm_campaign) ? params.utm_campaign[0] : params.utm_campaign;
    if (!eventId || sharedEventViewTracked.current || campaign !== 'event_rsvp' || !['tdf_web', 'tdf_mobile'].includes(source ?? '')) return;
    sharedEventViewTracked.current = true;
    analytics.capture('event_shared_viewed', {
      platform: 'mobile', event_id: eventId, attributed: true, source,
    });
  }, [analytics, eventId, params.utm_campaign, params.utm_source]);

  useEffect(() => {
    setRsvpStatus(rsvpQuery.data?.status ?? 'NONE');
    setShowRsvpOnProfile(rsvpQuery.data?.showOnProfile ?? showEventRsvpsOnProfile);
  }, [rsvpQuery.data, showEventRsvpsOnProfile]);

  useEffect(() => {
    const thumbnailUrls = (momentsQuery.data ?? [])
      .filter((moment) => moment.media.kind === 'image' && /^https?:\/\//i.test(moment.media.uri))
      .slice(0, 6)
      .map((moment) => moment.media.uri);
    if (thumbnailUrls.length === 0) return;
    void ExpoImage.prefetch(thumbnailUrls, { cachePolicy: 'memory-disk' }).catch(() => undefined);
  }, [momentsQuery.data]);

  useEffect(() => {
    if (!momentPublishFeedback) return undefined;
    const timer = setTimeout(() => setMomentPublishFeedback(null), 7000);
    return () => clearTimeout(timer);
  }, [momentPublishFeedback]);

  useEffect(() => {
    if (followedLiveArtists.length === 0) {
      setSelectedLiveArtistId(null);
      return;
    }
    if (selectedLiveArtistId && followedLiveArtists.some((artist) => String(artist.id) === selectedLiveArtistId)) {
      return;
    }
    setSelectedLiveArtistId(String(followedLiveArtists[0].id));
  }, [followedLiveArtists, selectedLiveArtistId]);

  useEffect(() => {
    if (!eventId || !activeBroadcastId) return undefined;
    const interval = setInterval(() => {
      void heartbeatLiveBroadcastSession(
        { eventId, broadcastId: activeBroadcastId, viewerDelta: 0 },
        { preferRemote: shouldPreferRemoteBroadcasts },
      ).then(() => {
        qc.invalidateQueries({ queryKey: ['event-live-broadcasts', eventId] });
      }).catch(() => undefined);
    }, 15000);

    return () => clearInterval(interval);
  }, [activeBroadcastId, eventId, qc, shouldPreferRemoteBroadcasts]);

  const rsvpMutation = useMutation({
    mutationFn: ({ status, profile }: { status: RSVPStatus; profile: boolean }) => {
      if (!eventId) throw new Error('Event not found');
      if (!token) throw new Error(english ? 'Sign in to RSVP.' : 'Inicia sesión para confirmar asistencia.');
      return Events.rsvp({ eventId, status, showOnProfile: profile });
    },
    onMutate: () => {
      rsvpMutationLock.current = true;
    },
    onSuccess: async (data, input) => {
      const pendingIntent = await readEventRsvpIntent(eventId);
      const canonicalStatus = input.status === 'GOING'
        ? 'accepted'
        : input.status === 'INTERESTED' ? 'maybe' : 'declined';
      setRsvpStatus(data.status);
      setShowRsvpOnProfile(data.showOnProfile);
      await clearEventRsvpIntent();
      qc.invalidateQueries({ queryKey: ['event', eventId] });
      qc.invalidateQueries({ queryKey: ['event-rsvp-summary', eventId] });
      qc.invalidateQueries({ queryKey: ['event-rsvp-feed'] });
      analytics.capture(rsvpQuery.data ? 'event_rsvp_updated' : 'event_rsvp_created', {
        platform: 'mobile', event_id: eventId, rsvp_status: canonicalStatus,
      });
      const source = Array.isArray(params.utm_source) ? params.utm_source[0] : params.utm_source;
      const campaign = Array.isArray(params.utm_campaign) ? params.utm_campaign[0] : params.utm_campaign;
      if (
        !sharedRsvpConversionCaptured.current
        && (pendingIntent?.sharedAttribution || (campaign === 'event_rsvp' && ['tdf_web', 'tdf_mobile'].includes(source ?? '')))
      ) {
        sharedRsvpConversionCaptured.current = true;
        analytics.capture('event_shared_visit_to_rsvp', {
          platform: 'mobile', event_id: eventId, rsvp_status: canonicalStatus,
        });
      }
      if (input.status === 'GOING' || input.status === 'INTERESTED') {
        analytics.capture('event_share_prompt_shown', { platform: 'mobile', event_id: eventId, rsvp_status: canonicalStatus });
        Alert.alert(
          locale.toLowerCase().startsWith('en') ? 'RSVP saved' : 'Asistencia guardada',
          locale.toLowerCase().startsWith('en') ? 'Would you like to share this event?' : '¿Quieres compartir este evento?',
          [
            { text: locale.toLowerCase().startsWith('en') ? 'Not now' : savedCopy.later, style: 'cancel' },
            { text: locale.toLowerCase().startsWith('en') ? 'Share' : 'Compartir', onPress: () => { void handleShareEvent('native', data.status); } },
          ],
        );
      } else {
        showToast(locale.toLowerCase().startsWith('en') ? "Your RSVP is now Can't go." : 'Marcaste que no irás.');
      }
    },
    onError: (err) => {
      Alert.alert(
        locale.toLowerCase().startsWith('en') ? 'Could not save your RSVP' : 'No pudimos guardar tu asistencia',
        describeApiError(err, locale.toLowerCase().startsWith('en') ? 'Please try again.' : 'Inténtalo de nuevo.'),
      );
    },
    onSettled: () => {
      rsvpMutationLock.current = false;
    },
  });

  const deleteRsvpMutation = useMutation({
    mutationFn: () => {
      if (!eventId) throw new Error('Event not found');
      return Events.deleteRSVP(eventId);
    },
    onMutate: () => {
      rsvpMutationLock.current = true;
    },
    onSuccess: () => {
      setRsvpStatus('NONE');
      qc.invalidateQueries({ queryKey: ['event-rsvp-summary', eventId] });
      qc.invalidateQueries({ queryKey: ['event-rsvp-feed'] });
      analytics.capture('event_rsvp_deleted', { platform: 'mobile', event_id: eventId });
      showToast(locale.toLowerCase().startsWith('en') ? 'Your RSVP was removed.' : 'Quitamos tu asistencia.');
    },
    onError: (error) => Alert.alert(
      locale.toLowerCase().startsWith('en') ? 'Could not remove your RSVP' : 'No pudimos quitar tu asistencia',
      describeApiError(error, locale.toLowerCase().startsWith('en') ? 'Please try again.' : 'Inténtalo de nuevo.'),
    ),
    onSettled: () => {
      rsvpMutationLock.current = false;
    },
  });

  useEffect(() => {
    if (!token || !eventId || !event || rsvpMutation.isPending) return;
    let active = true;
    void readEventRsvpIntent(eventId).then((intent) => {
      if (!active || !intent || resumedRsvpNonce.current === intent.nonce) return;
      resumedRsvpNonce.current = intent.nonce;
      if (!event.rsvpEligible) {
        Alert.alert(
          locale.toLowerCase().startsWith('en') ? 'RSVP unavailable' : 'No pudimos confirmar tu asistencia',
          locale.toLowerCase().startsWith('en')
            ? 'The event changed while you were signing in. Your RSVP was not applied.'
            : 'El evento cambió mientras iniciabas sesión. No registramos tu asistencia.',
          [
            { text: locale.toLowerCase().startsWith('en') ? 'Keep for later' : 'Conservar', style: 'cancel' },
            {
              text: locale.toLowerCase().startsWith('en') ? 'Discard RSVP' : 'Descartar',
              style: 'destructive',
              onPress: () => { void clearEventRsvpIntent(); },
            },
          ],
        );
        return;
      }
      setShowRsvpOnProfile(intent.showOnProfile);
      analytics.capture('event_rsvp_post_auth_resumed', {
        platform: 'mobile',
        event_id: eventId,
        rsvp_status: intent.status === 'GOING' ? 'accepted' : intent.status === 'INTERESTED' ? 'maybe' : 'declined',
        origin: intent.origin,
      });
      rsvpMutationLock.current = true;
      rsvpMutation.mutate({ status: intent.status, profile: intent.showOnProfile });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [analytics, event, eventId, locale, rsvpMutation, token]);

  const invitationMutation = useMutation({
    mutationFn: async () => {
      if (!eventId) throw new Error('Event not found');
      const target = invitee?.partyId;
      if (!target) throw new Error(english ? 'Choose the person to invite' : 'Selecciona la persona a invitar');
      return Events.sendInvitation({
        eventId,
        toUserId: String(target),
        fromUserId: normalizedPartyId ?? undefined,
        message: inviteMessage.trim() || undefined,
      });
    },
    onSuccess: () => {
      setInvitee(null);
      setInviteMessage('');
      qc.invalidateQueries({ queryKey: ['event-invitations', eventId] });
      setShowInviteModal(false);
      showToast(english ? 'Invitation sent' : 'Invitación enviada');
    },
    onError: (err) => {
      Alert.alert(english ? 'We couldn’t send the invitation' : 'No pudimos enviar la invitación', describeApiError(err, english ? 'Choose who to invite and try again.' : 'Elige a quién invitar e inténtalo de nuevo.'));
    },
  });

  const respondInvitationMutation = useMutation({
    mutationFn: ({ invitationId, status }: { invitationId: ID; status: EventInvitationStatus }) =>
      eventId
        ? Events.respondToInvitation(eventId, invitationId, status)
        : Promise.reject(new Error('Event not found')),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-invitations', eventId] });
    },
    onError: () => {
      Alert.alert(english ? 'We couldn’t update the invitation' : 'No pudimos actualizar la invitación', english ? 'Please try again.' : 'Inténtalo de nuevo.');
    },
  });

  const saveEventMutation = useMutation({
    mutationFn: ({ targetEventId, ownerPartyId }: { targetEventId: string; ownerPartyId: string }) => {
      return toggleSavedEvent(
        ownerPartyId,
        targetEventId,
        () => ownsParty(ownerPartyId),
      );
    },
    onSuccess: async ({ saved, serverAcknowledged }, { targetEventId, ownerPartyId }) => {
      qc.invalidateQueries({ queryKey: ['saved-event-ids', ownerPartyId] });
      if (!ownsParty(ownerPartyId)) return;
      if (serverAcknowledged) {
        analytics.capture('feature_favorite_changed', {
          platform: 'mobile',
          event_id: targetEventId,
          action: saved ? 'saved' : 'unsaved',
        });
        if (saved) void recordFirstValueCompletion(
          ownerPartyId,
          'event_saved',
          () => ownsParty(ownerPartyId),
          analytics,
        );
      }
      if (serverAcknowledged) {
        showToast(saved ? (english ? 'Event saved to your account.' : 'Evento guardado en tu cuenta.') : savedCopy.removedSuccess);
      } else {
        // Not a plain success: the person must know the account does not have it yet.
        Alert.alert(
          english ? 'Change waiting to sync' : 'Cambio pendiente de sincronización',
          english ? 'We saved it on this device and will sync it with your account when the connection is back.' : 'Lo guardamos en este dispositivo y lo sincronizaremos con tu cuenta cuando vuelva la conexión.',
        );
      }
    },
    onError: (_error, { ownerPartyId }) => {
      if (!ownsParty(ownerPartyId)) return;
      Alert.alert(english ? 'We couldn’t update your saved events' : 'No pudimos actualizar tus eventos guardados', english ? 'Please try again.' : 'Inténtalo de nuevo.');
    },
  });

  const createMomentMutation = useMutation({
    mutationFn: async (submission: MomentSubmission): Promise<MomentPublishOutcome[]> => {
      const { eventId, actor, preferRemote } = submission;
      const assertOwner = () => {
        if (!submission.stillOwns()) throw new Error(english ? 'Your session changed. Go back to the event with the active account before posting.' : 'Tu sesión cambió. Vuelve al evento con la cuenta activa antes de publicar.');
      };
      assertOwner();
      if (submission.media.length === 0) {
        throw new Error(english ? 'Choose an image or video before posting.' : 'Selecciona una imagen o video antes de publicar.');
      }

      const outcomes = new Array<MomentPublishOutcome>(submission.media.length);
      let nextIndex = 0;

      const publishNext = async (): Promise<void> => {
        while (nextIndex < submission.media.length) {
          const index = nextIndex;
          nextIndex += 1;
          const originalMedia = submission.media[index];

          try {
            let mediaForMoment = originalMedia;
            const notices: string[] = [];

            assertOwner();
            if (preferRemote && originalMedia.kind !== 'text') {
              const preparedMedia = await prepareMomentMediaForUpload(originalMedia);
              assertOwner();
              if (preparedMedia.kind === 'text') throw new Error(english ? 'This file can’t be uploaded.' : 'Archivo inválido para subir.');
              // An upload failure keeps the draft in the editor. It must never
              // become a locally saved item presented as a remote publication.
              const mediaUri = await Events.uploadMomentMedia(eventId, { ...preparedMedia, kind: preparedMedia.kind });
              mediaForMoment = { ...preparedMedia, uri: mediaUri };
            }

            assertOwner();
            const result = await createMomentFeedItem({
              eventId,
              authorName: actor.displayName,
              authorPartyId: actor.partyId,
              caption: submission.caption,
              media: mediaForMoment,
            }, { preferRemote, storageScope: actor.actorKey });
            assertOwner();

            if (result.source === 'local' && preferRemote && result.fallbackReason) {
              notices.push(result.fallbackReason);
            }

            outcomes[index] = {
              index,
              status: 'fulfilled',
              moment: result.moment,
              source: result.source,
              notices,
            };
          } catch (error) {
            outcomes[index] = {
              index,
              status: 'rejected',
              message: error instanceof Error ? error.message : (english ? 'We couldn’t post this moment.' : 'No pudimos publicar este momento.'),
            };
          }
        }
      };

      await Promise.all(
        Array.from(
          { length: Math.min(MOMENT_UPLOAD_CONCURRENCY, submission.media.length) },
          () => publishNext(),
        ),
      );
      return outcomes;
    },
    onSuccess: (outcomes, submission) => {
      if (!submission.stillOwns()) return;
      const fulfilled = outcomes.filter((outcome): outcome is MomentPublishSuccess => outcome.status === 'fulfilled');
      const rejected = outcomes.filter((outcome): outcome is MomentPublishFailure => outcome.status === 'rejected');
      const submittedIds = new Set(submission.optimisticIds);

      setPendingMoments((current) => current.filter((moment) => !submittedIds.has(moment.id)));

      if (fulfilled.length > 0) {
        qc.setQueryData<EventMoment[]>(submission.queryKey, (current = []) => {
          const publishedIds = new Set(fulfilled.map((outcome) => outcome.moment.id));
          return [
            ...fulfilled.map((outcome) => outcome.moment),
            ...current.filter((moment) => !publishedIds.has(moment.id)),
          ].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
        });
        qc.invalidateQueries({ queryKey: ['event-moments', submission.eventId] });
      }

      if (rejected.length > 0) {
        setMomentMedia(rejected.map((outcome) => submission.media[outcome.index]).filter((media) => media.kind !== 'text'));
        setMomentCaption(submission.caption);
        setShowMomentComposer(true);
      }

      const localCount = fulfilled.filter((outcome) => outcome.source === 'local').length;
      const notices = [...new Set(fulfilled.flatMap((outcome) => outcome.notices))];
      const rejectedMessages = [...new Set(rejected.map((outcome) => outcome.message))];
      const summary = [
        fulfilled.length > localCount
          ? (english
            ? `${fulfilled.length - localCount} ${fulfilled.length - localCount === 1 ? 'moment posted' : 'moments posted'}.`
            : `${fulfilled.length - localCount} ${fulfilled.length - localCount === 1 ? 'momento publicado' : 'momentos publicados'}.`)
          : null,
        localCount > 0
          ? (english
            ? `${localCount} ${localCount === 1 ? 'draft saved' : 'drafts saved'} only on this device; not posted on TDF.`
            : `${localCount} ${localCount === 1 ? 'borrador guardado' : 'borradores guardados'} solo en este dispositivo; no ${localCount === 1 ? 'está publicado' : 'están publicados'} en TDF.`)
          : null,
        rejected.length > 0
          ? (english
            ? `${rejected.length} ${rejected.length === 1 ? 'file went' : 'files went'} back to the editor to retry.`
            : `${rejected.length} ${rejected.length === 1 ? 'archivo volvió' : 'archivos volvieron'} al editor para reintentar.`)
          : null,
        ...notices,
        ...rejectedMessages,
      ].filter((value): value is string => Boolean(value));

      setMomentPublishFeedback({
        tone: rejected.length > 0 ? 'warning' : 'success',
        text: summary.join(' '),
      });
    },
    onError: (error, submission) => {
      if (!submission.stillOwns()) return;
      const submittedIds = new Set(submission.optimisticIds);
      setPendingMoments((current) => current.filter((moment) => !submittedIds.has(moment.id)));
      setMomentMedia(submission.media.filter((media) => media.kind !== 'text'));
      setMomentCaption(submission.caption);
      setShowMomentComposer(true);
      const message = error instanceof Error ? error.message : (english ? 'We couldn’t post your moment.' : 'No pudimos publicar tu momento.');
      setMomentPublishFeedback({ tone: 'warning', text: message });
    },
  });

  const reactionMutation = useMutation({
    mutationFn: ({ momentId, reaction, active }: {
      momentId: string;
      reaction: EventMomentReactionOption;
      active: boolean;
      ownerPartyId: string | null;
    }) => {
      if (!eventId) throw new Error('Event not found');
      return toggleMomentFeedReaction({
        eventId,
        momentId,
        actorKey: currentActor.actorKey,
        reaction,
        active,
      }, { preferRemote: shouldPreferRemoteMoments, storageScope: currentActor.actorKey });
    },
    onSuccess: (result, { ownerPartyId }) => {
      qc.invalidateQueries({ queryKey: ['event-moments', eventId] });
      void recordMomentReactionFirstValue(
        result,
        ownerPartyId,
        () => ownsParty(ownerPartyId),
        analytics,
      );
    },
    onError: (error) => {
      Alert.alert(english ? 'We couldn’t record your reaction' : 'No pudimos registrar tu reacción', describeApiError(error, english ? 'Please try again.' : 'Inténtalo de nuevo.'));
    },
  });

  const commentMutation = useMutation({
    mutationFn: ({ momentId, body }: { momentId: string; body: string }) => {
      if (!eventId) throw new Error('Event not found');
      return addMomentFeedComment({
        eventId,
        momentId,
        authorName: currentActor.displayName,
        authorPartyId: currentActor.partyId,
        body,
      }, { preferRemote: shouldPreferRemoteMoments, storageScope: currentActor.actorKey });
    },
    onSuccess: (_data, variables) => {
      setCommentDrafts((current) => ({ ...current, [variables.momentId]: '' }));
      qc.invalidateQueries({ queryKey: ['event-moments', eventId] });
    },
    onError: (error) => {
      Alert.alert(english ? 'We couldn’t send your comment' : 'No pudimos enviar tu comentario', describeApiError(error, english ? 'Please try again.' : 'Inténtalo de nuevo.'));
    },
  });

  const connectMomentAuthorMutation = useMutation({
    mutationFn: async (partyId: string) => {
      const numericPartyId = parsePositivePartyId(partyId);
      if (numericPartyId === null) throw new Error(english ? 'This profile is no longer available to connect.' : 'Este perfil ya no está disponible para conectar.');
      // Runtime gate: v2 connection request when social v2 is live, legacy otherwise.
      const binding = captureAuthSession(token);
      const socialMode = await qc.fetchQuery({
        queryKey: socialModeQueryKey(normalizedPartyId),
        queryFn: resolveSocialMode,
        staleTime: 60_000,
      });
      return connectWithParty(numericPartyId, socialMode.mode, { binding });
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['social-friends'] });
      qc.invalidateQueries({ queryKey: ['social-suggestions'] });
      qc.invalidateQueries({ queryKey: socialModeQueryKey(normalizedPartyId) });
      qc.invalidateQueries({ queryKey: socialV2QueryRoot(normalizedPartyId) });
      showToast(result.message);
    },
    onError: (error) => {
      qc.invalidateQueries({ queryKey: socialModeQueryKey(normalizedPartyId) });
      Alert.alert(english ? 'We couldn’t create the connection' : 'No pudimos crear la conexión', describeApiError(error, english ? 'Please try again.' : 'Inténtalo de nuevo.'));
    },
  });

  const stopActivePublisher = useCallback(async (options?: CloseLiveBroadcastOptions) => {
    const session = publisherSessionRef.current;
    publisherSessionRef.current = null;
    if (options?.updateState !== false) {
      setLivePreviewUrl(null);
    }
    if (session) {
      await session.stop();
    }
  }, []);

  const closeTrackedLiveBroadcast = useCallback(async (options?: CloseLiveBroadcastOptions) => {
    const active = activeLiveBroadcastRef.current;
    activeLiveBroadcastRef.current = null;
    if (options?.updateState !== false) {
      setActiveBroadcastId((current) => (active && current === active.broadcastId ? null : current));
    }
    await stopActivePublisher(options);
    if (!active) return;
    await endLiveBroadcastSession(
      {
        eventId: active.eventId,
        broadcastId: active.broadcastId,
        broadcasterPartyId: active.broadcasterPartyId,
      },
      { preferRemote: active.preferRemote },
    );
  }, [stopActivePublisher]);

  useEffect(() => () => {
    void closeTrackedLiveBroadcast({ updateState: false }).catch(() => undefined);
  }, [closeTrackedLiveBroadcast]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') {
        void closeTrackedLiveBroadcast()
          .then(() => {
            if (eventId) {
              qc.invalidateQueries({ queryKey: ['event-live-broadcasts', eventId] });
            }
          })
          .catch(() => undefined);
      }
    });

    return () => subscription.remove();
  }, [closeTrackedLiveBroadcast, eventId, qc]);

  const startLiveBroadcastMutation = useMutation({
    mutationFn: async () => {
      if (!eventId) throw new Error('Event not found');
      if (!token?.trim()) throw new Error(english ? 'Sign in to stream to the fan club.' : 'Inicia sesión para transmitir al fanclub.');
      if (!currentActor.partyId) throw new Error(english ? 'Your session has no linked identity to stream as a fan.' : 'Tu sesión no tiene una identidad vinculada para transmitir como fan.');
      if (!selectedLiveArtist) throw new Error(english ? 'Follow an artist in the lineup to stream to their fan club.' : 'Sigue a un artista del lineup para transmitir a su fanclub.');

      let created:
        | Awaited<ReturnType<typeof startLiveBroadcastSession>>
        | null = null;

      try {
        created = await startLiveBroadcastSession(
          {
            eventId,
            artistId: selectedLiveArtist.id,
            artistName: selectedLiveArtist.name,
            broadcasterName: currentActor.displayName,
            broadcasterPartyId: currentActor.partyId,
            title: broadcastTitle,
            description: broadcastDescription,
            quality: broadcastQuality,
          },
          { preferRemote: shouldPreferRemoteBroadcasts },
        );

        if (!created.broadcast.whipUrl) {
          if (created.broadcast.ingestUrl) {
            throw new Error('El servidor devolvió RTMP, pero la app móvil publica video en vivo por WHIP.');
          }
          throw new Error('El servidor no devolvió un endpoint de publicación para esta transmisión.');
        }

        const publisher = await startWhipBroadcastPublisher({
          whipUrl: created.broadcast.whipUrl,
          streamKey: created.broadcast.streamKey,
          quality: broadcastQuality,
        });

        return { ...created, publisher };
      } catch (error) {
        if (created) {
          await endLiveBroadcastSession(
            {
              eventId,
              broadcastId: created.broadcast.id,
              broadcasterPartyId: currentActor.partyId,
            },
            { preferRemote: shouldPreferRemoteBroadcasts },
          ).catch(() => undefined);
        }
        throw error;
      }
    },
    onSuccess: ({ broadcast, source, fallbackReason, publisher }) => {
      publisherSessionRef.current = publisher;
      activeLiveBroadcastRef.current = {
        eventId: broadcast.eventId,
        broadcastId: broadcast.id,
        broadcasterPartyId: currentActor.partyId,
        preferRemote: shouldPreferRemoteBroadcasts,
      };
      setLivePreviewUrl(publisher.previewUrl);
      setActiveBroadcastId(broadcast.id);
      setBroadcastTitle('');
      setBroadcastDescription('');
      qc.invalidateQueries({ queryKey: ['event-live-broadcasts', eventId] });
      const notices = [
        source === 'local' && shouldPreferRemoteBroadcasts
          ? fallbackReason ?? (english ? 'We couldn’t sync with the server.' : 'No pudimos sincronizar con el backend.')
          : null,
      ].filter((value): value is string => Boolean(value));
      Alert.alert(english ? 'Live' : 'En vivo', notices.join('\n\n') || (english ? `Streaming to ${broadcast.artistName}’s fan club.` : `Transmitiendo para el fanclub de ${broadcast.artistName}.`));
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : (english ? 'We couldn’t start the stream.' : 'No pudimos iniciar la transmisión.');
      Alert.alert('Error', message);
    },
  });

  const endLiveBroadcastMutation = useMutation({
    mutationFn: async (broadcast: EventLiveBroadcast) => {
      if (activeLiveBroadcastRef.current?.broadcastId === broadcast.id) {
        activeLiveBroadcastRef.current = null;
      }
      await stopActivePublisher();
      await endLiveBroadcastSession(
        {
          eventId: broadcast.eventId,
          broadcastId: broadcast.id,
          broadcasterPartyId: currentActor.partyId,
        },
        { preferRemote: shouldPreferRemoteBroadcasts },
      );
    },
    onSuccess: () => {
      setActiveBroadcastId(null);
      qc.invalidateQueries({ queryKey: ['event-live-broadcasts', eventId] });
      showToast(english ? 'Stream ended.' : 'Transmisión finalizada.');
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : (english ? 'We couldn’t end the stream.' : 'No pudimos finalizar la transmisión.');
      Alert.alert('Error', message);
    },
  });

  const ownsManagedMoment = useCallback((moment: EventMoment) => authorActionMounted.current
    && canPublishText && stillOwnsMoments() && Boolean(currentActor.partyId)
    && moment.authorPartyId === currentActor.partyId
    && String(moment.eventId) === String(event?.id ?? eventId) && /^[1-9][0-9]*$/.test(moment.id),
  [canPublishText, currentActor.partyId, event?.id, eventId, stillOwnsMoments]);

  const performAuthorAction = useCallback(async (selection: MomentAuthorSelection, kind: 'edit' | 'delete', caption = '') => {
    if (!selection.hasOwnership() || selection.epoch !== authorActionEpoch.current || authorActionLock.current) return;
    const attempt = Symbol('moment-author-action');
    authorActionLock.current = attempt; setAuthorActionPending(true); setAuthorActionError('');
    try {
      let changed: EventMoment | null = null;
      if (kind === 'edit') changed = await Events.editMoment(selection.moment, caption);
      else await Events.deleteMoment(selection.moment);
      if (!selection.hasOwnership()) return;
      qc.setQueryData<EventMoment[]>(momentsQueryKey, (current = []) => changed
        ? current.map((moment) => moment.id === selection.moment.id ? changed : moment)
        : current.filter((moment) => moment.id !== selection.moment.id));
      void qc.invalidateQueries({ queryKey: momentsQueryKey });
      void qc.invalidateQueries({ queryKey: ['interactions'] });
      if (selection.epoch === authorActionEpoch.current) {
        setEditingMoment(null); setDeletingMoment(null); setEditedCaption('');
        setMomentPublishFeedback({ tone: 'success', text: kind === 'edit' ? audioCopy.memoryUpdated : audioCopy.memoryDeleted });
      }
    } catch (error) {
      if (!selection.hasOwnership() || selection.epoch !== authorActionEpoch.current) return;
      const status = (error as { response?: { status?: number } } | null)?.response?.status;
      const message = status === 409 ? audioCopy.memoryConflict
        : status && [401, 403, 404].includes(status) ? audioCopy.memoryUnavailable
          : kind === 'edit' ? audioCopy.memoryNetworkFailure : audioCopy.memoryDeleteFailure;
      setAuthorActionError(message);
    } finally {
      if (authorActionLock.current === attempt) {
        authorActionLock.current = null;
        if (authorActionMounted.current) setAuthorActionPending(false);
      }
    }
  }, [audioCopy, momentsQueryKey, qc]);

  const openMomentEditor = useCallback((moment: EventMoment) => {
    if (!ownsManagedMoment(moment) || !moment.updatedAt || authorActionLock.current) return;
    const epoch = ++authorActionEpoch.current;
    setDeletingMoment(null);
    setEditingMoment({ moment, epoch, hasOwnership: () => ownsManagedMoment(moment) });
    setEditedCaption(moment.caption ?? ''); setAuthorActionError('');
  }, [ownsManagedMoment]);
  const closeAuthorDialog = useCallback(() => {
    if (authorActionLock.current) return;
    authorActionEpoch.current += 1;
    setEditingMoment(null); setDeletingMoment(null); setEditedCaption(''); setAuthorActionError('');
  }, []);
  const openMomentDeletion = useCallback((moment: EventMoment) => {
    if (!ownsManagedMoment(moment) || authorActionLock.current) return;
    const epoch = ++authorActionEpoch.current;
    setEditingMoment(null); setEditedCaption(''); setAuthorActionError('');
    setDeletingMoment({ moment, epoch, hasOwnership: () => ownsManagedMoment(moment) });
  }, [ownsManagedMoment]);

  const handleOpenTicketUrl = useCallback((ticketUrl?: string | null) => {
    if (ticketUrl) {
      Linking.openURL(ticketUrl).catch(() => {
        Alert.alert(english ? 'We couldn’t open the ticket sale' : 'No pudimos abrir la venta', english ? 'Check your connection and try again.' : 'Comprueba tu conexión e inténtalo otra vez.');
      });
    }
  }, [english]);

  const handleOpenMomentMedia = useCallback((media: EventMomentMedia) => {
    if (media.kind === 'text') return;
    if (media.kind === 'image') {
      setPreviewFailed(false);
      setPreviewLoading(true);
      setPreviewMedia(media);
      return;
    }

    Linking.openURL(media.uri).catch(() => {
      Alert.alert(english ? 'We couldn’t open this file' : 'No pudimos abrir este archivo', english ? 'Please try again.' : 'Inténtalo de nuevo.');
    });
  }, [english]);

  const handleWatchBroadcast = useCallback((broadcast: EventLiveBroadcast) => {
    if (!broadcast.playbackUrl || !/^https?:\/\//i.test(broadcast.playbackUrl.trim())) {
      Alert.alert(english ? 'Live' : 'En vivo', english ? 'This stream doesn’t have a public playback URL yet.' : 'Esta transmisión todavía no tiene una URL pública de reproducción.');
      return;
    }

    if (eventId) {
      void heartbeatLiveBroadcastSession(
        { eventId, broadcastId: broadcast.id, viewerDelta: 1 },
        { preferRemote: shouldPreferRemoteBroadcasts },
      ).then(() => {
        qc.invalidateQueries({ queryKey: ['event-live-broadcasts', eventId] });
      }).catch(() => undefined);
    }

    Linking.openURL(broadcast.playbackUrl).catch(() => {
      Alert.alert(english ? 'We couldn’t open the stream' : 'No pudimos abrir la transmisión', english ? 'Check your connection and try again.' : 'Comprueba tu conexión e inténtalo otra vez.');
    });
  }, [english, eventId, qc, shouldPreferRemoteBroadcasts]);

  const handleEndBroadcast = useCallback((broadcast: EventLiveBroadcast) => {
    endLiveBroadcastMutation.mutate(broadcast);
  }, [endLiveBroadcastMutation]);

  const handleRsvpPress = useCallback((status: RSVPStatus) => {
    if (status === 'NONE' || !eventId || rsvpMutationLock.current) return;
    const canonicalStatus = status === 'GOING' ? 'accepted' : status === 'INTERESTED' ? 'maybe' : 'declined';
    analytics.capture('event_rsvp_started', {
      platform: 'mobile', event_id: eventId, rsvp_status: canonicalStatus, origin: 'public_event_detail',
    });
    if (!token) {
      rsvpMutationLock.current = true;
      const source = Array.isArray(params.utm_source) ? params.utm_source[0] : params.utm_source;
      const campaign = Array.isArray(params.utm_campaign) ? params.utm_campaign[0] : params.utm_campaign;
      void saveEventRsvpIntent({
        eventId,
        status,
        showOnProfile: showRsvpOnProfile,
        origin: 'public_event_detail',
        sharedAttribution: campaign === 'event_rsvp' && ['tdf_web', 'tdf_mobile'].includes(source ?? ''),
      }).then((intent) => {
        analytics.capture('event_rsvp_auth_redirected', {
          platform: 'mobile', event_id: eventId, rsvp_status: canonicalStatus, auth_mode: 'signup', origin: intent.origin,
        });
        // The lock only covers saving the intent. Released here so the buttons
        // still work if the person backs out of sign-in without an account.
        rsvpMutationLock.current = false;
        router.push({
          pathname: '/auth',
          params: { mode: 'signup', intent: 'events', returnTo: intent.returnTo },
        });
      }).catch(() => {
        rsvpMutationLock.current = false;
        Alert.alert(
          locale.toLowerCase().startsWith('en') ? 'Could not keep your RSVP' : 'No pudimos guardar tu asistencia',
          locale.toLowerCase().startsWith('en') ? 'Please try again.' : 'Inténtalo de nuevo.',
        );
      });
      return;
    }
    rsvpMutationLock.current = true;
    rsvpMutation.mutate({ status, profile: showRsvpOnProfile });
  }, [analytics, eventId, locale, params.utm_campaign, params.utm_source, router, rsvpMutation, showRsvpOnProfile, token]);

  const handleToggleSaved = useCallback(async () => {
    if (!eventId) {
      Alert.alert(english ? 'We couldn’t find this event' : 'No encontramos este evento', english ? 'Go back to the events list and try again.' : 'Vuelve a la lista de eventos e inténtalo de nuevo.');
      return;
    }
    if (!normalizedPartyId) {
      Alert.alert(savedCopy.signInTitle, english ? 'You need a linked account to save events.' : 'Necesitas una cuenta vinculada para guardar eventos.');
      return;
    }
    if (savedEventIdsQuery.isError) {
      const result = await savedEventIdsQuery.refetch();
      if (result.isError) {
        Alert.alert(
          savedCopy.loadFailureTitle,
          english ? 'Check your connection, session and storage and try again.' : 'Comprueba tu conexión, sesión y almacenamiento e inténtalo nuevamente.',
        );
      }
      return;
    }
    saveEventMutation.mutate({ targetEventId: eventId, ownerPartyId: normalizedPartyId });
  }, [english, eventId, normalizedPartyId, saveEventMutation, savedEventIdsQuery, savedCopy]);

  const selectMomentMedia = useCallback(async (
    mode: 'camera' | 'photos' | 'video',
    selectionLimit = 1,
  ): Promise<DraftMomentMedia[]> => {
    if (mode === 'camera') {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(english ? 'Permission required' : 'Permiso requerido', english ? 'Turn on camera access to take photos of the event.' : 'Activa el acceso a la cámara para tomar fotos del evento.');
        return [];
      }
    }

    const result =
      mode === 'camera'
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ['images'],
            allowsEditing: true,
            quality: 0.8,
          })
        : mode === 'photos'
          ? await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              allowsMultipleSelection: true,
              orderedSelection: true,
              selectionLimit,
              quality: 0.8,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['videos'],
              allowsMultipleSelection: false,
              quality: 0.8,
              videoMaxDuration: 20,
            });

    if (result.canceled) return [];
    return result.assets.map((asset) => {
      const kind = asset.type === 'video' ? 'video' : 'image';
      return {
        kind,
        uri: asset.uri,
        mimeType: asset.mimeType ?? (kind === 'video' ? 'video/mp4' : 'image/jpeg'),
        width: asset.width > 0 ? asset.width : null,
        height: asset.height > 0 ? asset.height : null,
        durationMs: asset.duration ?? null,
        fileName: asset.fileName,
      };
    });
  }, [english]);

  const pickMomentMedia = useCallback(async (mode: 'camera' | 'photos' | 'video' | 'audio') => {
    if (!stillOwnsMoments()) return;
    if (mode === 'audio' && !canPickAudio) return;
    const remaining = MAX_MOMENT_MEDIA_SELECTION - momentMedia.length;
    if (remaining <= 0) {
      Alert.alert(
        english ? 'Gallery full' : 'Galería completa',
        english
          ? `You can post up to ${MAX_MOMENT_MEDIA_SELECTION} files at a time.`
          : `Puedes publicar hasta ${MAX_MOMENT_MEDIA_SELECTION} archivos a la vez.`,
      );
      return;
    }

    const pickerEpoch = ++momentPickerEpoch.current;
    let selected: DraftMomentMedia[];
    try {
      selected = mode === 'audio' ? await selectMomentAudio()
        : await selectMomentMedia(mode, mode === 'photos' ? remaining : 1);
    } catch (error) {
      if (!stillOwnsMoments() || momentPickerEpoch.current !== pickerEpoch) return;
      const message = error instanceof MomentAudioSelectionError
        ? error.code === 'format' ? audioCopy.audioFormats : error.code === 'size' ? audioCopy.audioSize : audioCopy.audioFile
        : audioCopy.audioPickerFailure;
      Alert.alert(audioCopy.audioSelectionFailure, message);
      return;
    }
    if (!stillOwnsMoments() || momentPickerEpoch.current !== pickerEpoch) return;
    if (selected.length === 0) return;

    setMomentMedia((current) => {
      const knownUris = new Set(current.map((media) => media.uri));
      const additions = selected.filter((media) => !knownUris.has(media.uri));
      return [...current, ...additions].slice(0, MAX_MOMENT_MEDIA_SELECTION);
    });
  }, [audioCopy, canPickAudio, english, momentMedia.length, selectMomentMedia, stillOwnsMoments]);

  const removeMomentMedia = useCallback((uri: string) => {
    setMomentMedia((current) => current.filter((media) => media.uri !== uri));
  }, []);

  const handlePublishMoments = useCallback(() => {
    if (!eventId || !hasMomentContent || createMomentMutation.isPending || !stillOwnsMoments()) return;
    momentPickerEpoch.current += 1;
    const mediaToPublish: DraftMomentMedia[] = momentMedia.length > 0 ? [...momentMedia]
      : [{ kind: 'text', uri: '', mimeType: 'text/plain' }];

    const optimisticIds = mediaToPublish.map(() => createOptimisticMomentId());
    const now = Date.now();
    const optimisticMoments = mediaToPublish.map<EventMoment>((media, index) => ({
      id: optimisticIds[index],
      eventId,
      authorName: currentActor.displayName,
      authorPartyId: currentActor.partyId,
      caption: momentCaption.trim() || null,
      media,
      createdAt: new Date(now + index).toISOString(),
      reactions: {},
      comments: [],
    })).reverse();
    const submission: MomentSubmission = {
      caption: momentCaption,
      media: mediaToPublish,
      optimisticIds,
      eventId,
      actor: currentActor,
      preferRemote: shouldPreferRemoteMoments,
      queryKey: momentsQueryKey,
      stillOwns: stillOwnsMoments,
    };

    setPendingMoments((current) => [...optimisticMoments, ...current]);
    setMomentCaption('');
    setMomentMedia([]);
    setShowMomentComposer(false);
    createMomentMutation.mutate(submission);
  }, [createMomentMutation, currentActor, eventId, hasMomentContent, momentCaption, momentMedia, momentsQueryKey, shouldPreferRemoteMoments, stillOwnsMoments]);

  const handleCommentChange = useCallback((momentId: string, value: string) => {
    setCommentDrafts((current) => ({ ...current, [momentId]: value }));
  }, []);

  const handleCommentSubmit = useCallback((momentId: string) => {
    const draft = commentDrafts[momentId] ?? '';
    commentMutation.mutate({ momentId, body: draft });
  }, [commentDrafts, commentMutation]);

  const handleConnectAuthor = useCallback((partyId: string) => {
    connectMomentAuthorMutation.mutate(partyId);
  }, [connectMomentAuthorMutation]);

  if (!eventId) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <Text style={styles.error}>{english ? 'We couldn’t find this event' : 'No encontramos este evento'}</Text>
          <TouchableOpacity style={styles.backButton} onPress={() => router.back()} accessibilityRole="button">
            <Text style={styles.backButtonText}>{english ? 'Back' : 'Volver'}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.actionPrimary} />
      </View>
    );
  }

  if (isError || !event) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{english ? 'We couldn’t load the event' : 'No pudimos cargar el evento'}</Text>
        <Text style={styles.text}>{english ? 'Check your connection and try again.' : 'Comprueba tu conexión e inténtalo nuevamente.'}</Text>
        <TouchableOpacity style={styles.backButton} onPress={() => void refetchEvent()} accessibilityRole="button">
          <Text style={styles.backButtonText}>{savedCopy.retry}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} accessibilityRole="button">
          <Text style={styles.backButtonText}>{english ? 'Back to events' : 'Volver a eventos'}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const startDate = new Date(event.startTime);
  const endDate = event.endTime ? new Date(event.endTime) : null;
  const acceptedCount = rsvpSummaryQuery.data?.goingCount ?? event.rsvpCount ?? 0;
  const interestedCount = rsvpSummaryQuery.data?.interestedCount ?? event.rsvpInterestedCount ?? 0;
  const rsvpBusy = rsvpMutation.isPending || deleteRsvpMutation.isPending;
  const invitations = invitationsQuery.data ?? [];
  const isSaved = savedEventIdsQuery.data?.ids.includes(String(event.id)) ?? false;
  const momentCount = displayedMoments.length;
  const liveBroadcasts = liveBroadcastsQuery.data ?? [];
  const liveBroadcastCount = countLiveBroadcasts(liveBroadcasts);
  const activeBroadcast = activeBroadcastId
    ? liveBroadcasts.find((broadcast) => broadcast.id === activeBroadcastId) ?? null
    : null;
  const hasLivePublisher = Boolean(activeBroadcast && livePreviewUrl);
  const canStartLiveBroadcast =
    Boolean(token?.trim()) &&
    Boolean(currentActor.partyId) &&
    Boolean(selectedLiveArtist) &&
    !hasLivePublisher &&
    !startLiveBroadcastMutation.isPending;
  return (
    <ScreenErrorBoundary>
    <SafeAreaView style={styles.container}>
      <ScrollView testID="eventDetailScroll" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel={english ? 'Back' : 'Volver'}
          hitSlop={8}
        >
          <Text style={styles.backButtonText}>{english ? '← Back' : '← Volver'}</Text>
        </TouchableOpacity>

        {event.imageUrl ? (
          <Image
            source={{ uri: event.imageUrl }}
            style={styles.image}
            accessibilityLabel={english ? `Image for ${event.title}` : `Imagen de ${event.title}`}
          />
        ) : (
          <View style={styles.imageFallback}>
            <MaterialCommunityIcons name="calendar-star" size={42} color={colors.actionPrimary} />
            <Text style={styles.imageFallbackText}>{english ? 'Featured event' : 'Evento destacado'}</Text>
          </View>
        )}

        <Text style={styles.title}>{event.title}</Text>
        {/* When and where, before anything else: the first questions a visitor has. */}
        <Text style={styles.titleMeta}>
          {[
            formatEventMoment(startDate, { locale, eventTimeZone: event.timezone, userTimeZone: timezone }),
            event.venue?.name?.trim(),
          ].filter(Boolean).join(' · ')}
        </Text>
        <InteractionBar kind="event" entityKey={String(event.id)} />
        {event.workflowStateCode === 'cancelled' ? (
          <View style={styles.cancelledBanner} accessibilityRole="text">
            <Text style={styles.cancelledBannerText}>{english ? 'Cancelled' : 'Cancelado'}</Text>
          </View>
        ) : null}
        <TicketPurchaseCard
          requiresSignInForAvailability={!token?.trim()}
          tiers={ticketTiersQuery.data ?? []}
          fallbackPrice={event.ticketPrice}
          fallbackCurrency={event.currency ?? displayCurrency}
          externalTicketUrl={event.ticketUrl}
          canBuyInternally={isEventTicketPurchaseEligible(event)}
          isLoading={ticketTiersQuery.isLoading}
          isError={ticketTiersQuery.isError}
          onBuy={() => router.push(token?.trim()
            ? { pathname: '/ticketCheckout', params: { eventId: String(event.id) } }
            : { pathname: '/auth', params: { returnTo: `/ticketCheckout?eventId=${encodeURIComponent(String(event.id))}` } })}
          onOpenExternal={() => handleOpenTicketUrl(event.ticketUrl)}
          onRetry={() => void ticketTiersQuery.refetch()}
        />
        <EventQrScanEntry eventId={event.id} eventTitle={event.title} />
        {externalTicketSources.length > 1 ? (
          <View style={styles.ticketSourcesCard}>
            <Text style={styles.ticketSourcesTitle}>{english ? 'Ticket options' : 'Opciones de compra'}</Text>
            <Text style={styles.ticketSourcesSubtitle}>
              {english ? 'This event is available on several platforms.' : 'Este evento está disponible en varias plataformas.'}
            </Text>
            {externalTicketSources.map((source) => (
              <TouchableOpacity
                key={`${source.provider}:${source.url}`}
                style={styles.ticketSourceButton}
                onPress={() => handleOpenTicketUrl(source.url)}
                accessibilityRole="link"
                accessibilityLabel={english ? `Buy on ${source.label}` : `Comprar en ${source.label}`}
              >
                <Text style={styles.ticketSourceLabel}>{source.label}</Text>
                <Text style={styles.ticketSourcePrice}>
                  {typeof source.priceCents === 'number'
                    ? formatTicketMoney(source.priceCents, source.currency ?? event.currency ?? displayCurrency, locale)
                    : (english ? 'View tickets' : 'Ver entradas')}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        <View style={styles.tabSwitch} accessibilityRole="tablist">
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'details' && styles.tabButtonActive]}
            onPress={() => setActiveTab('details')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'details' }}
            hitSlop={{ top: 6, bottom: 6 }}
          >
            <Text style={[styles.tabButtonText, activeTab === 'details' && styles.tabButtonTextActive]}>
              {english ? 'Details' : 'Detalles'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'moments' && styles.tabButtonActive]}
            onPress={() => setActiveTab('moments')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'moments' }}
            hitSlop={{ top: 6, bottom: 6 }}
          >
            <Text style={[styles.tabButtonText, activeTab === 'moments' && styles.tabButtonTextActive]}>
              {english
                ? (momentCount > 0 ? `Moments (${momentCount})` : 'Moments')
                : (momentCount > 0 ? `Momentos (${momentCount})` : 'Momentos')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'live' && styles.tabButtonActive]}
            onPress={() => setActiveTab('live')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'live' }}
            hitSlop={{ top: 6, bottom: 6 }}
          >
            <Text style={[styles.tabButtonText, activeTab === 'live' && styles.tabButtonTextActive]}>
              {english
                ? (liveBroadcastCount > 0 ? `Live (${liveBroadcastCount})` : 'Live')
                : (liveBroadcastCount > 0 ? `En Vivo (${liveBroadcastCount})` : 'En Vivo')}
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'details' ? (
          <>
            <View style={styles.section}>
              <Text style={styles.label}>{english ? 'Date and time' : 'Fecha y hora'}</Text>
              <Text style={styles.text}>
                {formatEventMoment(startDate, { locale, eventTimeZone: event.timezone, userTimeZone: timezone })}
              </Text>
              <Text style={styles.text}>
                {endDate
                  ? `${english ? 'Until' : 'Hasta el'} ${formatEventMoment(endDate, { locale, eventTimeZone: event.timezone, userTimeZone: timezone })}`
                  : (english ? 'End time to be confirmed' : 'Fin por confirmar')}
              </Text>
            </View>

            {event.venue ? (
              <View style={styles.section}>
                <Text style={styles.label}>{english ? 'Venue' : 'Lugar'}</Text>
                <Text style={styles.text}>{event.venue.name}</Text>
                {[event.venue.address, event.venue.city].some(part => part?.trim()) ? (
                  <Text style={styles.text}>
                    {[event.venue.address, event.venue.city].map(part => part?.trim()).filter(Boolean).join(', ')}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {event.artists && event.artists.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.label}>{english ? 'Artists' : 'Artistas'}</Text>
                {event.artists.map((artist) => (
                  <View key={artist.id} style={styles.artistItem}>
                    <Text style={styles.artistName}>{artist.name}</Text>
                    {artist.genres ? <Text style={styles.artistGenres}>{artist.genres.join(', ')}</Text> : null}
                  </View>
                ))}
              </View>
            ) : null}

            {event.description ? (
              <View style={styles.section}>
                <Text style={styles.label}>{english ? 'About the event' : 'Acerca del evento'}</Text>
                <Text style={styles.text}>{event.description}</Text>
              </View>
            ) : null}

            <View style={styles.section} accessibilityState={{ busy: rsvpBusy }}>
              <Text style={styles.label}>{english ? 'Your RSVP' : 'Tu asistencia'}</Text>
              <Text style={styles.helperText} accessibilityLiveRegion="polite">
                {acceptedCount + interestedCount === 0
                  ? (english ? 'Be the first to say you are going.' : 'Sé la primera persona en confirmar.')
                  : english
                    ? `${acceptedCount} going · ${interestedCount} interested`
                    : `${acceptedCount} ${acceptedCount === 1 ? 'va' : 'van'} · a ${interestedCount} ${interestedCount === 1 ? 'le' : 'les'} interesa`}
              </Text>
              {!token ? (
                <Text style={styles.helperText}>{english ? 'Choose an option and we will take you to create an account. You can also sign in.' : 'Elige una opción y te llevaremos a crear una cuenta. También podrás iniciar sesión.'}</Text>
              ) : null}
              {!event.rsvpEligible ? (
                <Text style={styles.rsvpUnavailable} accessibilityLiveRegion="polite">
                  {english ? 'This event is not accepting new RSVPs.' : 'Este evento ya no recibe confirmaciones de asistencia.'}
                </Text>
              ) : null}
              {rsvpQuery.isLoading ? <Text style={styles.text}>{english ? 'Loading RSVP…' : 'Cargando tu asistencia…'}</Text> : null}
              {rsvpQuery.isError ? (
                <View accessibilityLiveRegion="polite">
                  <Text style={styles.rsvpUnavailable}>{english ? 'Could not load your RSVP. Check your connection.' : 'No pudimos cargar tu asistencia. Comprueba tu conexión.'}</Text>
                  <TouchableOpacity
                    style={styles.removeRsvpButton}
                    onPress={() => { void rsvpQuery.refetch(); }}
                    accessibilityRole="button"
                  >
                    <Text style={styles.removeRsvpButtonText}>{english ? 'Retry' : savedCopy.retry}</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              <View style={styles.rsvpButtons}>
                <TouchableOpacity
                  style={[styles.rsvpButton, rsvpStatus === 'GOING' && styles.rsvpButtonActive]}
                  onPress={() => handleRsvpPress('GOING')}
                  disabled={rsvpBusy || !event.rsvpEligible}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: rsvpStatus === 'GOING', disabled: rsvpBusy || !event.rsvpEligible }}
                >
                  <Text style={[styles.rsvpButtonText, rsvpStatus === 'GOING' && styles.rsvpButtonTextActive]}>
                    ✓ {english ? 'Going' : 'Voy'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.rsvpButton, rsvpStatus === 'INTERESTED' && styles.rsvpButtonActive]}
                  onPress={() => handleRsvpPress('INTERESTED')}
                  disabled={rsvpBusy || !event.rsvpEligible}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: rsvpStatus === 'INTERESTED', disabled: rsvpBusy || !event.rsvpEligible }}
                >
                  <Text style={[styles.rsvpButtonText, rsvpStatus === 'INTERESTED' && styles.rsvpButtonTextActive]}>
                    ♥ {english ? 'Interested' : 'Me interesa'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.rsvpButton, rsvpStatus === 'NOT_GOING' && styles.rsvpButtonActive]}
                  onPress={() => handleRsvpPress('NOT_GOING')}
                  disabled={rsvpBusy || !event.rsvpEligible}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: rsvpStatus === 'NOT_GOING', disabled: rsvpBusy || !event.rsvpEligible }}
                >
                  <Text style={[styles.rsvpButtonText, rsvpStatus === 'NOT_GOING' && styles.rsvpButtonTextActive]}>
                    ✕ {english ? "Can't go" : 'No iré'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.rsvpPrivacyRow}>
                <View style={styles.rsvpPrivacyCopy}>
                  <Text style={styles.rsvpPrivacyTitle}>{english ? 'Show this RSVP on my profile' : 'Mostrar mi asistencia en mi perfil'}</Text>
                  <Text style={styles.helperText}>{english ? "Can't go is never published." : '“No iré” nunca se publica.'}</Text>
                </View>
                <Switch
                  value={showRsvpOnProfile}
                  onValueChange={(nextValue) => {
                    if (rsvpMutationLock.current) return;
                    setShowRsvpOnProfile(nextValue);
                    if (rsvpStatus !== 'NONE' && token) {
                      rsvpMutationLock.current = true;
                      rsvpMutation.mutate({ status: rsvpStatus, profile: nextValue });
                    }
                  }}
                  disabled={rsvpBusy}
                  accessibilityLabel={english ? 'Show this RSVP on my profile' : 'Mostrar mi asistencia en mi perfil'}
                />
              </View>
              {rsvpStatus !== 'NONE' && token ? (
                <TouchableOpacity
                  style={[styles.removeRsvpButton, rsvpBusy && styles.buttonDisabled]}
                  onPress={() => {
                    if (rsvpMutationLock.current) return;
                    rsvpMutationLock.current = true;
                    deleteRsvpMutation.mutate();
                  }}
                  disabled={rsvpBusy}
                  accessibilityRole="button"
                >
                  <Text style={styles.removeRsvpButtonText}>{english ? 'Remove my RSVP' : 'Quitar mi asistencia'}</Text>
                </TouchableOpacity>
              ) : null}
              <View style={styles.shareRow}>
                <TouchableOpacity style={[styles.shareButton, (!event.isPublic || !event.publicListable) && styles.buttonDisabled]} disabled={!event.isPublic || !event.publicListable} onPress={() => void handleShareEvent('native')} accessibilityRole="button">
                  <Text style={styles.shareButtonText}>{english ? 'Share' : 'Compartir'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.shareButton, (!event.isPublic || !event.publicListable) && styles.buttonDisabled]} disabled={!event.isPublic || !event.publicListable} onPress={() => void handleShareEvent('copy')} accessibilityRole="button">
                  <Text style={styles.shareButtonText}>{english ? 'Copy link' : 'Copiar enlace'}</Text>
                </TouchableOpacity>
              </View>
            </View>

            {savedEventIdsQuery.data && savedEventIdsQuery.data.source !== 'server' ? (
              <Text style={styles.helperText} accessibilityLiveRegion="polite">{savedCopy.cacheNotice}</Text>
            ) : null}
            <View style={styles.actionRow}>
              <TouchableOpacity
                style={[
                  styles.saveEventButton,
                  isSaved && styles.saveEventButtonActive,
                  saveEventMutation.isPending && styles.buttonDisabled,
                ]}
                onPress={() => void handleToggleSaved()}
                disabled={saveEventMutation.isPending || savedEventIdsQuery.isLoading}
                accessibilityRole="button"
                accessibilityLabel={savedEventIdsQuery.isError ? savedCopy.retrySavedAccessibility : isSaved ? savedCopy.removeAccessibility : savedCopy.saveAccessibility}
                accessibilityState={{ busy: saveEventMutation.isPending || savedEventIdsQuery.isLoading, disabled: saveEventMutation.isPending || savedEventIdsQuery.isLoading }}
              >
                <Text style={[styles.saveEventButtonText, isSaved && styles.saveEventButtonTextActive]}>
                  {savedEventIdsQuery.isLoading ? savedCopy.loading : saveEventMutation.isPending
                    ? savedCopy.saving
                    : savedEventIdsQuery.isError
                      ? savedCopy.retrySaved
                      : isSaved
                        ? savedCopy.saved
                        : savedCopy.save}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.inviteButton} onPress={() => setShowInviteModal(true)} accessibilityRole="button">
                <Text style={styles.inviteButtonText}>{english ? 'Invite friends' : 'Invitar amistades'}</Text>
              </TouchableOpacity>
            </View>

            <ExperienceReviews
              targetKind="event"
              targetId={String(event.id)}
              title={english ? 'Event reviews' : 'Reseñas del evento'}
            />
          </>
        ) : activeTab === 'moments' ? (
          <>
            <View style={styles.section}>
              <View style={styles.momentHero}>
                <View style={styles.momentHeroCopy}>
                  <Text style={styles.momentHeroTitle}>{english ? 'Event moments' : 'Momentos del evento'}</Text>
                  <Text style={styles.momentHeroText}>
                    {english ? 'Share photos or short videos, react and connect with the people who were here.' : 'Comparte fotos o videos cortos, reacciona y conecta con quienes estuvieron aquí.'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.primaryPillButton, createMomentMutation.isPending && styles.buttonDisabled]}
                  onPress={() => setShowMomentComposer(true)}
                  disabled={createMomentMutation.isPending}
                >
                  <Text style={styles.primaryPillButtonText}>
                    {createMomentMutation.isPending ? (english ? 'Posting…' : 'Publicando…') : (english ? 'Share' : 'Compartir')}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.momentHintRow}>
                <Text style={styles.helperText}>
                  {english ? 'Posting as' : 'Publicas como'} {currentActor.displayName}
                  {token?.trim() ? '' : (english ? ' · without a session the moment stays saved on this device' : ' · sin token el momento queda guardado localmente')}
                </Text>
              </View>
              {momentPublishFeedback ? (
                <View
                  style={[
                    styles.momentFeedback,
                    momentPublishFeedback.tone === 'warning' && styles.momentFeedbackWarning,
                  ]}
                  accessibilityLiveRegion="polite"
                >
                  <MaterialCommunityIcons
                    name={momentPublishFeedback.tone === 'warning' ? 'alert-circle-outline' : 'check-circle-outline'}
                    size={18}
                    color={momentPublishFeedback.tone === 'warning' ? colors.warningBorder : colors.success}
                  />
                  <Text
                    style={[
                      styles.momentFeedbackText,
                      momentPublishFeedback.tone === 'warning' && styles.momentFeedbackTextWarning,
                    ]}
                  >
                    {momentPublishFeedback.text}
                  </Text>
                </View>
              ) : null}
            </View>

            {featuredMoments.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.label}>{english ? 'Top moments' : 'Top Momentos'}</Text>
                <View style={styles.highlightList}>
                  {featuredMoments.map((moment) => (
                    <View key={`highlight-${moment.id}`} style={styles.highlightCard}>
                      <Text style={styles.highlightAuthor}>{moment.authorName}</Text>
                      <Text style={styles.highlightCaption} numberOfLines={2}>
                        {moment.caption ?? (moment.media.kind === 'video'
                          ? (english ? 'Featured event video' : 'Video destacado del evento')
                          : moment.media.kind === 'audio'
                            ? (english ? 'Featured event audio' : 'Audio destacado del evento')
                            : (english ? 'Featured event photo' : 'Foto destacada del evento'))}
                      </Text>
                      <Text style={styles.highlightMeta}>
                        {countMomentReactions(moment)} {english ? 'reactions' : 'reacciones'} · {moment.comments.length} {english ? 'comments' : 'comentarios'}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            <View style={styles.section}>
              <Text style={styles.label}>Feed</Text>
              {momentsQuery.isLoading && pendingMoments.length === 0 ? (
                <ActivityIndicator color={colors.actionPrimary} />
              ) : momentCount === 0 ? (
                <View style={styles.emptyMomentsCard}>
                  <MaterialCommunityIcons name="image-multiple-outline" size={32} color={colors.textSecondary} />
                  <Text style={styles.emptyMomentsTitle}>{english ? 'No moments yet' : 'Todavía no hay momentos'}</Text>
                  <Text style={styles.emptyMomentsText}>
                    {english ? 'Upload the first photo or short video to bring this event’s social side to life.' : 'Sube la primera foto o video corto para activar el lado social de este evento.'}
                  </Text>
                </View>
              ) : (
                <View style={styles.momentList}>
                  {displayedMoments.map((moment, index) => (
                    <EventMomentCard
                      locale={locale}
                      key={moment.id}
                      moment={moment}
                      currentActorKey={currentActor.actorKey}
                      currentPartyId={currentActor.partyId}
                      featured={featuredMomentIds.has(moment.id)}
                      pending={pendingMomentIds.has(moment.id)}
                      imagePriority={index < 2 ? 'high' : 'normal'}
                      reactionDisabled={reactionMutation.isPending}
                      reactionOptions={reactionOptions}
                      reactionUnavailableLabel={
                        locale === 'en'
                          ? 'No synchronized reactions. Refresh catalogs to react.'
                          : 'Sin reacciones sincronizadas. Actualiza los catálogos para reaccionar.'
                      }
                      commentDisabled={commentMutation.isPending}
                      connectDisabled={connectMomentAuthorMutation.isPending}
                      commentDraft={commentDrafts[moment.id] ?? ''}
                      onChangeComment={handleCommentChange}
                      onSubmitComment={handleCommentSubmit}
                      onToggleReaction={(momentId, reaction, active) => reactionMutation.mutate({
                        active,
                        momentId,
                        reaction,
                        ownerPartyId: normalizedPartyId,
                      })}
                      onCanonicalReactionPosted={() => { void recordMomentReactionFirstValue(
                        { source: 'remote', selected: true }, normalizedPartyId,
                        () => ownsParty(normalizedPartyId), analytics,
                      ); }}
                      onConnectAuthor={handleConnectAuthor}
                      onOpenMedia={handleOpenMomentMedia}
                      onEditMoment={canPublishText ? openMomentEditor : undefined}
                      onDeleteMoment={canPublishText ? openMomentDeletion : undefined}
                      managementDisabled={authorActionPending}
                    />
                  ))}
                </View>
              )}
            </View>
          </>
        ) : (
          <>
            <View style={styles.section}>
              <Text style={styles.label}>{english ? 'Streams' : 'Transmisiones'}</Text>
              {liveBroadcastsQuery.isLoading ? (
                <ActivityIndicator color={colors.actionPrimary} />
              ) : liveBroadcasts.length === 0 ? (
                <View style={styles.emptyMomentsCard}>
                  <MaterialCommunityIcons name="broadcast-off" size={32} color={colors.textSecondary} />
                  <Text style={styles.emptyMomentsTitle}>{english ? 'No streams' : 'No hay transmisiones'}</Text>
                  <Text style={styles.emptyMomentsText}>
                    {english ? 'When a fan goes live from this event, it will show up here.' : 'Cuando un fan salga en vivo desde este evento, aparecerá aquí.'}
                  </Text>
                </View>
              ) : (
                <View style={styles.momentList}>
                  {liveBroadcasts.map((broadcast) => (
                    <EventLiveBroadcastCard
                      key={broadcast.id}
                      broadcast={broadcast}
                      currentPartyId={currentActor.partyId}
                      ending={endLiveBroadcastMutation.isPending}
                      onWatch={handleWatchBroadcast}
                      onEnd={handleEndBroadcast}
                    />
                  ))}
                </View>
              )}
            </View>
            {showBroadcastStudio || hasLivePublisher ? (
              <>
              <View style={styles.section}>
                <View style={styles.liveHero}>
                  <View style={styles.liveHeroHeader}>
                    <View style={styles.liveHeroTitleRow}>
                      <MaterialCommunityIcons name="broadcast" size={20} color={colors.danger} />
                      <Text style={styles.liveHeroTitle}>{english ? 'Live fan club' : 'Fanclub en vivo'}</Text>
                    </View>
                    {hasLivePublisher ? (
                      <View style={styles.liveNowBadge}>
                        <Text style={styles.liveNowBadgeText}>{english ? 'Streaming' : 'Transmitiendo'}</Text>
                      </View>
                    ) : null}
                  </View>

                  {livePreviewUrl ? (
                    <RTCView
                      streamURL={livePreviewUrl}
                      objectFit="cover"
                      mirror={false}
                      style={styles.livePreview}
                    />
                  ) : (
                    <View style={styles.livePreviewPlaceholder}>
                      <MaterialCommunityIcons name="video-wireless-outline" size={34} color="#fecaca" />
                      <Text style={styles.livePreviewText}>{english ? 'Preview when you start' : 'Vista previa al iniciar'}</Text>
                    </View>
                  )}

                  <Text style={styles.liveHeroMeta}>
                    {english ? 'Streaming as' : 'Transmites como'} {currentActor.displayName}
                    {selectedLiveArtist ? (english ? ` for ${selectedLiveArtist.name}` : ` para ${selectedLiveArtist.name}`) : ''}
                  </Text>
                </View>
              </View>

              <View style={styles.section}>
                <Text style={styles.label}>{english ? 'Fan club' : 'Fanclub'}</Text>
                {!token?.trim() ? (
                  <Text style={styles.helperText}>{english ? 'Sign in to stream to the fan club.' : 'Inicia sesión para transmitir al fanclub.'}</Text>
                ) : null}
                {!currentActor.partyId ? (
                  <Text style={styles.helperText}>{english ? 'Your session needs a linked identity to stream.' : 'Tu sesión necesita una identidad vinculada para transmitir.'}</Text>
                ) : null}
                {eventArtists.length === 0 ? (
                  <Text style={styles.text}>{english ? 'This event has no linked artists yet.' : 'Este evento todavía no tiene artistas asociados.'}</Text>
                ) : followedLiveArtistIdsQuery.isLoading ? (
                  <ActivityIndicator color={colors.actionPrimary} />
                ) : followedLiveArtists.length === 0 ? (
                  <Text style={styles.text}>{english ? 'Follow an artist in the lineup to stream to their fan club.' : 'Sigue a un artista del lineup para transmitir a su fanclub.'}</Text>
                ) : (
                  <View style={styles.liveArtistChips}>
                    {followedLiveArtists.map((artist) => {
                      const active = String(artist.id) === String(selectedLiveArtist?.id);
                      return (
                        <TouchableOpacity
                          key={String(artist.id)}
                          style={[styles.liveArtistChip, active && styles.liveArtistChipActive]}
                          onPress={() => setSelectedLiveArtistId(String(artist.id))}
                          disabled={hasLivePublisher || startLiveBroadcastMutation.isPending}
                        >
                          <Text style={[styles.liveArtistChipText, active && styles.liveArtistChipTextActive]}>
                            {artist.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>

              <View style={styles.section}>
                <Text style={styles.label}>{english ? 'Your stream' : 'Tu transmisión'}</Text>
                <View style={styles.inputGroup}>
                  <TextInput
                    placeholderTextColor={colors.textSecondary}
                    placeholder={english ? 'Title' : 'Título'}
                    value={broadcastTitle}
                    onChangeText={setBroadcastTitle}
                    style={styles.input}
                    maxLength={80}
                    editable={!hasLivePublisher && !startLiveBroadcastMutation.isPending}
                  />
                  <TextInput
                    placeholderTextColor={colors.textSecondary}
                    placeholder={english ? 'Optional description' : 'Descripción opcional'}
                    value={broadcastDescription}
                    onChangeText={setBroadcastDescription}
                    style={[styles.input, styles.inputMultiline]}
                    multiline
                    maxLength={280}
                    editable={!hasLivePublisher && !startLiveBroadcastMutation.isPending}
                  />
                  <View style={styles.liveQualityRow}>
                    {LIVE_QUALITY_OPTIONS.map((quality) => {
                      const active = broadcastQuality === quality;
                      return (
                        <TouchableOpacity
                          key={quality}
                          style={[styles.liveQualityButton, active && styles.liveQualityButtonActive]}
                          onPress={() => setBroadcastQuality(quality)}
                          disabled={hasLivePublisher || startLiveBroadcastMutation.isPending}
                        >
                          <Text style={[styles.liveQualityText, active && styles.liveQualityTextActive]}>
                            {quality}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {hasLivePublisher && activeBroadcast ? (
                    <TouchableOpacity
                      style={[styles.liveEndButton, endLiveBroadcastMutation.isPending && styles.buttonDisabled]}
                      onPress={() => handleEndBroadcast(activeBroadcast)}
                      disabled={endLiveBroadcastMutation.isPending}
                    >
                      <MaterialCommunityIcons name="stop-circle-outline" size={18} color="#fff" />
                      <Text style={styles.liveEndButtonText}>
                        {endLiveBroadcastMutation.isPending ? (english ? 'Ending...' : 'Cerrando...') : (english ? 'End stream' : 'Terminar transmisión')}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[
                        styles.liveStartButton,
                        !canStartLiveBroadcast && styles.buttonDisabled,
                      ]}
                      onPress={() => startLiveBroadcastMutation.mutate()}
                      disabled={!canStartLiveBroadcast}
                    >
                      <MaterialCommunityIcons name="broadcast" size={18} color="#fff" />
                      <Text style={styles.liveStartButtonText}>
                        {startLiveBroadcastMutation.isPending ? (english ? 'Starting...' : 'Iniciando...') : (english ? 'Go live' : 'Iniciar en vivo')}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              </>
            ) : (
              <View style={styles.section}>
                <TouchableOpacity
                  style={styles.secondaryButton}
                  onPress={() => setShowBroadcastStudio(true)}
                  accessibilityRole="button"
                  accessibilityHint={english ? 'Shows the options to go live for a fan club' : 'Muestra las opciones para salir en vivo para un fanclub'}
                >
                  <Text style={[styles.secondaryButtonText, styles.broadcastDisclosureText]}>{english ? 'Stream from this event' : 'Transmitir desde este evento'}</Text>
                </TouchableOpacity>
              </View>
            )}
          </>
        )}
      </ScrollView>

      <Modal
        visible={Boolean(previewMedia)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewMedia(null)}
        accessibilityViewIsModal
      >
        <SafeAreaView style={styles.previewModal}>
          <View style={styles.previewHeader}>
            <TouchableOpacity
              style={styles.previewCloseButton}
              onPress={() => setPreviewMedia(null)}
              accessibilityRole="button"
              accessibilityLabel={english ? 'Close preview' : 'Cerrar vista previa'}
            >
              <MaterialCommunityIcons name="close" size={26} color="#fff" />
            </TouchableOpacity>
          </View>
          <View style={styles.previewBody}>
            {previewLoading && !previewFailed ? (
              <ActivityIndicator style={styles.previewLoader} size="large" color="#fff" />
            ) : null}
            {previewFailed ? (
              <View style={styles.previewError}>
                <MaterialCommunityIcons name="image-off-outline" size={42} color="#cbd5e1" />
                <Text style={styles.previewErrorText}>{english ? 'We couldn’t load this photo.' : 'No pudimos cargar esta foto.'}</Text>
              </View>
            ) : previewMedia ? (
              <ExpoImage
                source={{
                  uri: previewMedia.uri,
                  width: previewMedia.width,
                  height: previewMedia.height,
                }}
                style={styles.previewImage}
                contentFit="contain"
                cachePolicy="memory-disk"
                priority="high"
                transition={100}
                onDisplay={() => setPreviewLoading(false)}
                onError={() => {
                  setPreviewLoading(false);
                  setPreviewFailed(true);
                }}
                accessibilityRole="image"
                accessibilityLabel={english ? 'Photo preview' : 'Vista previa de la foto'}
              />
            ) : null}
          </View>
        </SafeAreaView>
      </Modal>

      <Modal
        visible={showMomentComposer}
        transparent
        animationType="slide"
        onRequestClose={closeMomentComposer}
        accessibilityViewIsModal
      >
        <SafeAreaView style={styles.modal}>
          <View style={styles.modalHeader}>
            <TouchableOpacity
              style={styles.modalHeaderAction}
              onPress={closeMomentComposer}
              accessibilityRole="button"
              accessibilityLabel={english ? 'Close moment composer' : 'Cerrar compositor de momento'}
            >
              <Text style={styles.modalClose}>{english ? 'Close' : 'Cerrar'}</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>{english ? 'Share a moment' : 'Compartir momento'}</Text>
            <View style={{ width: 60 }} />
          </View>
          <View style={styles.modalContent}>
            <Text style={styles.modalMessage}>
              {english
                ? `Choose up to ${MAX_MOMENT_MEDIA_SELECTION} photos or add a short video.`
                : `Elige hasta ${MAX_MOMENT_MEDIA_SELECTION} fotos o agrega un video corto.`}
              {canPublishText ? (english ? ' You can also write a memory without attaching files.' : ' También puedes escribir un recuerdo sin adjuntar archivos.') : ''}
              {canPickAudio ? (english ? ' Or choose an audio file of up to 25 MB.' : ' O elige un archivo de audio de hasta 25 MB.') : ''}
              {english ? ' Your moment will be posted once TDF confirms it was saved.' : ' Tu momento estará publicado cuando TDF confirme que se guardó.'}
            </Text>

            <View style={styles.momentMediaActions}>
              <TouchableOpacity style={styles.secondaryActionButton} onPress={() => void pickMomentMedia('camera')}>
                <Text style={styles.secondaryActionButtonText}>{english ? 'Take photo' : 'Tomar foto'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryActionButton} onPress={() => void pickMomentMedia('photos')}>
                <Text style={styles.secondaryActionButtonText}>{english ? 'Choose photos' : 'Elegir fotos'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryActionButton} onPress={() => void pickMomentMedia('video')}>
                <Text style={styles.secondaryActionButtonText}>{english ? 'Add video' : 'Agregar video'}</Text>
              </TouchableOpacity>
              {canPickAudio ? <TouchableOpacity style={styles.secondaryActionButton}
                accessibilityRole="button" accessibilityLabel={audioCopy.addAudio}
                onPress={() => void pickMomentMedia('audio')}>
                <Text style={styles.secondaryActionButtonText}>{audioCopy.addAudio}</Text>
              </TouchableOpacity> : null}
            </View>

            {momentMedia.length > 0 ? (
              <View style={styles.selectedMomentCard}>
                <Text style={styles.selectedMomentSummary} accessibilityLiveRegion="polite">
                  {momentMedia.length} {momentMedia.length === 1 ? (english ? 'file ready' : 'archivo listo') : (english ? 'files ready' : 'archivos listos')}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.selectedMomentList}
                >
                  {momentMedia.map((media, index) => (
                    <View key={media.uri} style={styles.selectedMomentTile}>
                      {media.kind === 'image' ? (
                        <ExpoImage
                          source={{ uri: media.uri, width: media.width, height: media.height }}
                          style={styles.selectedMomentThumbnail}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                          transition={80}
                          accessibilityRole="image"
                          accessibilityLabel={english ? `Selected photo ${index + 1}` : `Foto seleccionada ${index + 1}`}
                        />
                      ) : (
                        <View style={styles.selectedVideoThumbnail}>
                          <MaterialCommunityIcons name={media.kind === 'audio' ? 'music-note' : 'play-circle-outline'} size={30} color="#f8fafc" />
                          <Text style={styles.selectedVideoText}>{media.kind === 'audio' ? media.fileName || 'Audio' : 'Video'}</Text>
                        </View>
                      )}
                      <TouchableOpacity
                        style={styles.removeMediaButton}
                        onPress={() => removeMomentMedia(media.uri)}
                        accessibilityRole="button"
                        accessibilityLabel={english ? `Remove file ${index + 1}` : `Quitar archivo ${index + 1}`}
                      >
                        <MaterialCommunityIcons name="close-circle" size={24} color="#fff" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {momentMedia.some((media) => media.kind === 'audio') ? (
              <Text style={styles.modalMessage}>{audioCopy.publicAudioNotice}</Text>
            ) : null}

            <View style={styles.inputGroup}>
              <TextInput
                placeholderTextColor={colors.textSecondary}
                placeholder={english ? 'Add context, the lineup or a quick vibe' : 'Agrega contexto, lineup o una vibra rápida'}
                accessibilityLabel={english ? 'Moment description' : 'Descripción del momento'}
                value={momentCaption}
                onChangeText={setMomentCaption}
                style={[styles.input, styles.inputMultiline]}
                multiline
                maxLength={280}
              />
              <TouchableOpacity
                style={[
                  styles.primaryButton,
                  (!hasMomentContent || createMomentMutation.isPending) && styles.buttonDisabled,
                ]}
                onPress={handlePublishMoments}
                disabled={!hasMomentContent || createMomentMutation.isPending}
                accessibilityRole="button"
                accessibilityState={{ disabled: !hasMomentContent || createMomentMutation.isPending }}
              >
                <Text style={styles.primaryButtonText}>
                  {createMomentMutation.isPending
                    ? (english ? 'Posting…' : 'Publicando…')
                    : momentMedia.some((media) => media.kind === 'audio')
                      ? momentMedia.length > 1 ? audioCopy.publishPublicMoments : audioCopy.publishPublicAudio
                      : momentMedia.length > 1
                      ? (english ? `Post ${momentMedia.length} moments` : `Publicar ${momentMedia.length} momentos`)
                      : (english ? 'Post moment' : 'Publicar momento')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {activeEdit ? <Modal visible transparent animationType="slide" accessibilityViewIsModal onRequestClose={closeAuthorDialog}>
        <SafeAreaView style={styles.modal}>
          <View style={styles.modalHeader}>
            <Text accessibilityRole="header" style={styles.modalTitle}>{audioCopy.editMemory}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={audioCopy.cancelEdit} style={styles.modalHeaderAction}
              disabled={authorActionPending} accessibilityState={{ disabled: authorActionPending }} onPress={closeAuthorDialog}>
              <Text style={styles.modalClose}>{audioCopy.cancel}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.modalContent}>
            <TextInput placeholderTextColor={colors.textSecondary} value={editedCaption} onChangeText={setEditedCaption} multiline maxLength={280}
              editable={!authorActionPending} accessibilityLabel={audioCopy.editDescription} style={[styles.input, styles.inputMultiline]} />
            {authorActionError ? <Text accessibilityRole="alert" style={styles.modalMessage}>{authorActionError}</Text> : null}
            <TouchableOpacity accessibilityRole="button" style={[styles.primaryButton,
              (authorActionPending || (activeEdit.moment.media.kind === 'text' && !editedCaption.trim())
                || editedCaption.trim() === (activeEdit.moment.caption ?? '')) && styles.buttonDisabled]}
              accessibilityState={{ disabled: authorActionPending || (activeEdit.moment.media.kind === 'text' && !editedCaption.trim()) || editedCaption.trim() === (activeEdit.moment.caption ?? '') }}
              disabled={authorActionPending || (activeEdit.moment.media.kind === 'text' && !editedCaption.trim()) || editedCaption.trim() === (activeEdit.moment.caption ?? '')}
              onPress={() => { void performAuthorAction(activeEdit, 'edit', editedCaption); }}>
              <Text style={styles.primaryButtonText}>{authorActionPending ? audioCopy.saving : audioCopy.saveMemory}</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal> : null}

      {activeDelete ? <Modal visible transparent animationType="slide" accessibilityViewIsModal onRequestClose={closeAuthorDialog}>
        <SafeAreaView style={styles.modal}>
          <View style={styles.modalHeader}>
            <Text accessibilityRole="header" style={styles.modalTitle}>{audioCopy.deleteMemory}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={audioCopy.cancelDeleteMemory} style={styles.modalHeaderAction}
              disabled={authorActionPending} accessibilityState={{ disabled: authorActionPending }} onPress={closeAuthorDialog}>
              <Text style={styles.modalClose}>{audioCopy.cancel}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.modalContent}>
            <Text style={styles.modalMessage}>{audioCopy.deleteMemoryBody}</Text>
            {authorActionError ? <Text accessibilityRole="alert" style={styles.modalMessage}>{authorActionError}</Text> : null}
            <TouchableOpacity accessibilityRole="button" disabled={authorActionPending}
              accessibilityState={{ disabled: authorActionPending }} style={[styles.primaryButton, styles.destructiveButton, authorActionPending && styles.buttonDisabled]}
              onPress={() => { void performAuthorAction(activeDelete, 'delete'); }}>
              <Text style={[styles.primaryButtonText, styles.destructiveButtonText]}>{authorActionPending ? audioCopy.saving : audioCopy.confirmDeleteMemory}</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal> : null}

      <Modal
        visible={showInviteModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowInviteModal(false)}
        accessibilityViewIsModal
      >
        <SafeAreaView style={styles.modal}>
          <View style={styles.modalHeader}>
            <TouchableOpacity
              style={styles.modalHeaderAction}
              onPress={() => setShowInviteModal(false)}
              accessibilityRole="button"
              accessibilityLabel={english ? 'Close invitations' : 'Cerrar invitaciones'}
            >
              <Text style={styles.modalClose}>{english ? 'Close' : 'Cerrar'}</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>{english ? 'Invite friends' : 'Invitar amigos'}</Text>
            <View style={{ width: 60 }} />
          </View>
          <View style={styles.modalContent}>
            <Text style={styles.modalMessage}>{english ? 'Search for the person by name to send them the invitation.' : 'Busca a la persona por nombre para enviarle la invitación.'}</Text>
            <View style={styles.inputGroup}>
              <PartySelector value={invitee} onChange={setInvitee} excludedPartyIds={normalizedPartyId ? [Number(normalizedPartyId)] : []} label="Persona a invitar" context="event_invitation" />
              <TextInput
                placeholderTextColor={colors.textSecondary}
                placeholder={english ? 'Message (optional)' : 'Mensaje (opcional)'}
                accessibilityLabel={english ? 'Optional message' : 'Mensaje opcional'}
                value={inviteMessage}
                onChangeText={setInviteMessage}
                style={[styles.input, styles.inputMultiline]}
                multiline
              />
              <TouchableOpacity
                style={[styles.primaryButton, (invitationMutation.isPending || !invitee) && styles.buttonDisabled]}
                onPress={() => invitationMutation.mutate()}
                disabled={invitationMutation.isPending || !invitee}
                accessibilityRole="button"
                accessibilityState={{ disabled: invitationMutation.isPending || !invitee }}
              >
                <Text style={styles.primaryButtonText}>
                  {invitationMutation.isPending ? (english ? 'Sending…' : 'Enviando…') : (english ? 'Send invitation' : 'Enviar invitación')}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.invitationList}>
              <Text style={[styles.label, { marginTop: 12 }]}>{english ? 'Invitations' : 'Invitaciones'}</Text>
              {invitationsQuery.isLoading ? (
                <ActivityIndicator color={colors.actionPrimary} />
              ) : invitations.length === 0 ? (
                <Text style={styles.text}>{english ? 'You haven’t sent any invitations yet.' : 'Aún no has enviado invitaciones.'}</Text>
              ) : (
                invitations.map((inv) => (
                  <View key={String(inv.id)} style={styles.invitationItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.invitationTitle}>{english ? 'Invitation to a TDF account' : 'Invitación a una cuenta TDF'}</Text>
                      <Text style={styles.invitationMeta}>
                        {english ? 'Status' : 'Estado'}: <Text style={styles.invitationStatus}>{inv.status}</Text>
                      </Text>
                      {inv.message ? <Text style={styles.invitationMeta}>{english ? 'Message' : 'Mensaje'}: {inv.message}</Text> : null}
                    </View>
                    {normalizedPartyId && String(inv.toUserId) === normalizedPartyId ? (
                      <View style={styles.invitationActions}>
                        <TouchableOpacity
                          style={[styles.secondaryButton, respondInvitationMutation.isPending && styles.buttonDisabled]}
                          onPress={() => respondInvitationMutation.mutate({ invitationId: inv.id, status: 'ACCEPTED' })}
                          disabled={respondInvitationMutation.isPending}
                        >
                          <Text style={styles.secondaryButtonText}>{english ? 'Accept' : 'Aceptar'}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.secondaryButton, respondInvitationMutation.isPending && styles.buttonDisabled]}
                          onPress={() => respondInvitationMutation.mutate({ invitationId: inv.id, status: 'DECLINED' })}
                          disabled={respondInvitationMutation.isPending}
                        >
                          <Text style={styles.secondaryButtonText}>{english ? 'Decline' : 'Rechazar'}</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>
                ))
              )}
            </View>
          </View>
        </SafeAreaView>
      </Modal>
      <Toast opacity={toast.opacity} message={toast.message} />
    </SafeAreaView>
    </ScreenErrorBoundary>
  );
}

type AppColors = ReturnType<typeof useAppTheme>['colors'];

const createStyles = (colors: AppColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.canvas },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { paddingBottom: 24 },
  backButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  backButtonText: { fontSize: 14, color: colors.actionPrimary, fontWeight: '600' },
  image: { width: '100%', height: 240, backgroundColor: colors.surfaceMuted },
  imageFallback: {
    width: '100%',
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.selected,
  },
  imageFallbackText: { color: colors.actionPrimary, fontWeight: '700' },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.textPrimary,
    paddingHorizontal: 16,
    paddingTop: 16,
    marginBottom: 4,
  },
  titleMeta: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.textSecondary,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  cancelledBanner: {
    alignSelf: 'flex-start',
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 999,
    backgroundColor: colors.dangerSurface,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  cancelledBannerText: { color: colors.danger, fontWeight: '800' },
  tabSwitch: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  tabButton: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    minHeight: 44,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  tabButtonActive: {
    backgroundColor: colors.selected,
    borderColor: colors.actionPrimary,
  },
  tabButtonText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  tabButtonTextActive: {
    color: colors.actionPrimary,
  },
  section: { paddingHorizontal: 16, marginBottom: 16, gap: 10 },
  label: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, textTransform: 'uppercase', marginBottom: 6 },
  text: { fontSize: 14, color: colors.textPrimary, lineHeight: 20 },
  helperText: { fontSize: 12, color: colors.textSecondary, marginBottom: 6 },
  price: { fontSize: 18, fontWeight: '700', color: colors.actionPrimary, marginBottom: 8 },
  ticketButton: {
    backgroundColor: colors.actionPrimary,
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: 'center',
    marginTop: 8,
  },
  ticketButtonText: { color: colors.actionPrimaryContrast, fontWeight: '600', fontSize: 14 },
  ticketSourcesCard: {
    gap: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 14,
    padding: 14,
    backgroundColor: colors.surfaceMuted,
  },
  ticketSourcesTitle: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  ticketSourcesSubtitle: {
    color: colors.textSecondary,
    fontSize: 13,
    marginBottom: 2,
  },
  ticketSourceButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  ticketSourceLabel: {
    flex: 1,
    color: colors.actionPrimary,
    fontWeight: '800',
  },
  ticketSourcePrice: {
    color: colors.actionPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  ticketTierList: {
    gap: 10,
  },
  ticketTierCard: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 8,
    padding: 12,
    gap: 6,
    backgroundColor: colors.surface,
  },
  ticketTierCardActive: {
    borderColor: colors.actionPrimary,
    backgroundColor: colors.selected,
  },
  ticketTierHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  ticketTierName: {
    flex: 1,
    color: colors.textPrimary,
    fontWeight: '800',
  },
  ticketTierPrice: {
    color: colors.actionPrimary,
    fontWeight: '800',
  },
  ticketTierDescription: {
    color: colors.textSecondary,
    lineHeight: 18,
  },
  ticketTierMeta: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  ticketForm: {
    gap: 10,
  },
  ticketFormRow: {
    flexDirection: 'row',
    gap: 10,
  },
  ticketQuantityField: {
    width: 110,
    gap: 6,
  },
  ticketTotalBox: {
    flex: 1,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: 10,
    justifyContent: 'center',
  },
  ticketFieldLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  ticketTotalText: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: '800',
    marginTop: 4,
  },
  ticketOrdersBox: {
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: 12,
  },
  ticketOrdersTitle: {
    color: colors.textPrimary,
    fontWeight: '800',
  },
  ticketOrderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 8,
    padding: 10,
  },
  ticketOrderTitle: {
    color: colors.textPrimary,
    fontWeight: '700',
  },
  ticketOrderMeta: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  ticketOrderAmount: {
    color: colors.actionPrimary,
    fontWeight: '800',
  },
  artistItem: {
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  artistName: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  artistGenres: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  rsvpButtons: { flexDirection: 'row', gap: 8, marginTop: 8 },
  rsvpButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 6,
    alignItems: 'center',
  },
  rsvpButtonActive: { backgroundColor: colors.actionPrimary, borderColor: colors.actionPrimary },
  rsvpButtonText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  rsvpButtonTextActive: { color: colors.actionPrimaryContrast },
  rsvpUnavailable: { color: colors.danger, fontSize: 13, lineHeight: 19 },
  rsvpPrivacyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12, minHeight: 48 },
  rsvpPrivacyCopy: { flex: 1 },
  rsvpPrivacyTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  removeRsvpButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  removeRsvpButtonText: { color: colors.danger, fontSize: 14, fontWeight: '700' },
  shareRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  shareButton: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.actionPrimary, borderRadius: 8 },
  shareButtonText: { color: colors.actionPrimary, fontSize: 14, fontWeight: '700' },
  actionRow: { flexDirection: 'row', gap: 8, marginHorizontal: 16, marginBottom: 8 },
  saveEventButton: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.actionPrimary, borderRadius: 8 },
  saveEventButtonActive: { backgroundColor: colors.selected },
  saveEventButtonText: { fontSize: 14, fontWeight: '700', color: colors.actionPrimary },
  saveEventButtonTextActive: { color: colors.actionPrimary },
  inviteButton: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.actionPrimary, borderRadius: 8 },
  inviteButtonText: { fontSize: 14, fontWeight: '700', color: colors.actionPrimary },
  momentHero: {
    borderRadius: 18,
    backgroundColor: '#0f172a',
    padding: 16,
    gap: 12,
  },
  momentHeroCopy: {
    gap: 6,
  },
  momentHeroTitle: {
    color: '#f8fafc',
    fontSize: 20,
    fontWeight: '800',
  },
  momentHeroText: {
    color: '#cbd5e1',
    lineHeight: 20,
  },
  liveHero: {
    borderRadius: 14,
    backgroundColor: '#111827',
    padding: 14,
    gap: 12,
  },
  liveHeroHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  liveHeroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  liveHeroTitle: {
    color: '#f8fafc',
    fontSize: 18,
    fontWeight: '800',
  },
  liveNowBadge: {
    borderRadius: 999,
    backgroundColor: colors.dangerSurface,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  liveNowBadgeText: {
    color: colors.danger,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  livePreview: {
    width: '100%',
    height: 220,
    borderRadius: 12,
    backgroundColor: '#020617',
    overflow: 'hidden',
  },
  livePreviewPlaceholder: {
    height: 180,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#7f1d1d',
    backgroundColor: '#1f2937',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  livePreviewText: {
    color: '#fecaca',
    fontWeight: '800',
  },
  liveHeroMeta: {
    color: '#e5e7eb',
    lineHeight: 19,
    fontWeight: '600',
  },
  liveArtistChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  liveArtistChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.surface,
  },
  liveArtistChipActive: {
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerSurface,
  },
  liveArtistChipText: {
    color: colors.textPrimary,
    fontWeight: '800',
    fontSize: 12,
  },
  liveArtistChipTextActive: {
    color: colors.danger,
  },
  liveQualityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  liveQualityButton: {
    flex: 1,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingVertical: 9,
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  liveQualityButtonActive: {
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerSurface,
  },
  liveQualityText: {
    color: colors.textPrimary,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  liveQualityTextActive: {
    color: colors.danger,
  },
  liveStartButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    borderRadius: 8,
    backgroundColor: colors.dangerAction,
    paddingVertical: 12,
  },
  liveStartButtonText: {
    color: colors.dangerActionContrast,
    fontWeight: '800',
  },
  liveEndButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    borderRadius: 8,
    backgroundColor: colors.dangerAction,
    paddingVertical: 12,
  },
  liveEndButtonText: {
    color: colors.dangerActionContrast,
    fontWeight: '800',
  },
  momentHintRow: {
    marginTop: 2,
  },
  momentFeedback: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.success,
  },
  momentFeedbackWarning: {
    backgroundColor: colors.warningSurface,
    borderColor: colors.warningBorder,
  },
  momentFeedbackText: {
    flex: 1,
    color: colors.success,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  momentFeedbackTextWarning: {
    color: colors.textPrimary,
  },
  primaryPillButton: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    backgroundColor: colors.actionPrimary,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  primaryPillButtonText: {
    color: colors.actionPrimaryContrast,
    fontWeight: '700',
  },
  highlightList: {
    gap: 10,
  },
  highlightCard: {
    borderRadius: 14,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: 12,
    gap: 6,
  },
  highlightAuthor: {
    color: colors.textPrimary,
    fontWeight: '800',
  },
  highlightCaption: {
    color: colors.textPrimary,
    lineHeight: 18,
  },
  highlightMeta: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  emptyMomentsCard: {
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    padding: 24,
    backgroundColor: colors.surfaceMuted,
  },
  emptyMomentsTitle: {
    color: colors.textPrimary,
    fontWeight: '800',
    fontSize: 16,
  },
  emptyMomentsText: {
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  momentList: {
    gap: 12,
  },
  previewModal: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.98)',
  },
  previewHeader: {
    minHeight: 56,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  previewCloseButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
  },
  previewBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  previewLoader: {
    ...StyleSheet.absoluteFillObject,
  },
  previewError: {
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 24,
  },
  previewErrorText: {
    color: '#e2e8f0',
    fontWeight: '600',
  },
  modal: { flex: 1, backgroundColor: colors.canvas },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  modalHeaderAction: { minWidth: 60, minHeight: 44, justifyContent: 'center' },
  modalClose: { fontSize: 14, color: colors.actionPrimary, fontWeight: '600' },
  modalTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  modalContent: { flex: 1, paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  modalMessage: { fontSize: 14, color: colors.textSecondary, textAlign: 'left', lineHeight: 20 },
  inputGroup: { gap: 10 },
  input: { borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 10, padding: 10, color: colors.textPrimary, backgroundColor: colors.surface },
  inputMultiline: { minHeight: 70, textAlignVertical: 'top' },
  primaryButton: { backgroundColor: colors.actionPrimary, paddingVertical: 12, borderRadius: 8, alignItems: 'center' },
  primaryButtonText: { color: colors.actionPrimaryContrast, fontWeight: '700' },
  buttonDisabled: { opacity: 0.6 },
  destructiveButton: { backgroundColor: colors.dangerAction },
  destructiveButtonText: { color: colors.dangerActionContrast },
  momentMediaActions: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  secondaryActionButton: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  secondaryActionButtonText: {
    color: colors.textPrimary,
    fontWeight: '700',
    fontSize: 12,
  },
  selectedMomentCard: {
    gap: 10,
  },
  selectedMomentSummary: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  selectedMomentList: {
    gap: 10,
    paddingRight: 4,
  },
  selectedMomentTile: {
    width: 104,
    height: 104,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: colors.surfaceMuted,
  },
  selectedMomentThumbnail: {
    width: '100%',
    height: '100%',
  },
  selectedVideoThumbnail: {
    flex: 1,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  selectedVideoText: {
    color: '#f8fafc',
    fontWeight: '700',
  },
  removeMediaButton: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
  },
  invitationList: { gap: 8 },
  invitationItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 10,
    padding: 10,
  },
  invitationTitle: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  invitationMeta: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  invitationStatus: { fontWeight: '700', color: colors.actionPrimary },
  invitationActions: { flexDirection: 'row', gap: 6 },
  secondaryButton: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.selected },
  secondaryButtonText: { color: colors.actionPrimary, fontWeight: '700', fontSize: 12 },
  broadcastDisclosureText: { fontSize: 15, textAlign: 'center', paddingVertical: 6 },
  error: { fontSize: 14, color: colors.danger },
});
