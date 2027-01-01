import { get } from '../api/client';
import { InteractionBar } from '../features/interactions/InteractionBar';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { shareDirectoryEntry } from '../lib/directorySharing';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import * as Linking from 'expo-linking';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Directory, type DirectoryEntityType } from '../api/directory';
import { useAnalytics } from '../analytics/AnalyticsProvider';
import { useAuth } from '../providers/AuthProvider';
import { useAppTheme } from '../theme/ThemeProvider';
import { formatEventMoment } from '../lib/time';
import { directoryKindLabel } from '../lib/directoryLabels';
import { useOptionalUserSettings } from '../providers/UserSettingsProvider';
import { DirectoryPreviewImage } from './DirectoryPreviewImage';

type DetailValue = Record<string, unknown>;

const textValue = (value: unknown): string | undefined => typeof value === 'string' ? value : undefined;
// Event times arrive as ISO text; show them the way a person reads a date.
// They render in the event's own zone (then the user's, then the phone's).
const dateValue = (value: unknown, eventTimeZone?: string, userTimeZone?: string, locale = 'es'): string | undefined => {
  const text = textValue(value);
  if (!text) return undefined;
  return formatEventMoment(text, { locale, eventTimeZone, userTimeZone, style: 'longDateTime', fallback: text });
};
const arrayValue = (value: unknown): DetailValue[] => Array.isArray(value) ? value.filter((item): item is DetailValue => Boolean(item) && typeof item === 'object') : [];

function FeedImage({ slug, file, label }: { slug: string; file: string; label: string }) {
  const photo = useQuery({
    queryKey: ['directory-feed-image', slug, file],
    queryFn: () => get<string>('/directory/profiles/' + encodeURIComponent(slug) + '/feed/' + encodeURIComponent(file)),
    gcTime: 0,
  });
  return photo.data ? <Image accessibilityLabel={label} source={{ uri: photo.data }} resizeMode="contain" style={{ width: '100%', height: 240 }} /> : null;
}

const loadDetail = async (kind: DirectoryEntityType, identifier: string): Promise<DetailValue> => {
  if (kind === 'profile') return await Directory.profile(identifier) as unknown as DetailValue;
  if (kind === 'classified') return await Directory.classified(identifier) as unknown as DetailValue;
  if (kind === 'event') return await Directory.event(identifier) as unknown as DetailValue;
  return await Directory.venue(identifier) as unknown as DetailValue;
};

export function DirectoryPublicDetailScreen({ kind, identifier }: { kind: DirectoryEntityType; identifier: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const analytics = useAnalytics();
  const { token } = useAuth();
  const { colors } = useAppTheme();
  const settings = useOptionalUserSettings();
  const userTimeZone = settings?.timezone;
  const english = settings?.locale?.startsWith('en') ?? false;
  const dateLocale = english ? 'en-US' : 'es';
  const [message, setMessage] = useState(() => (english ? 'Hi, I saw your profile in the TDF directory and would like to talk.' : 'Hola, vi tu perfil en el directorio de TDF y quisiera conversar.'));
  const [actionMode, setActionMode] = useState<'contact' | 'invite'>('contact');
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [selectedClassifiedId, setSelectedClassifiedId] = useState('');
  const [selectedReviewInteractionId, setSelectedReviewInteractionId] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewBody, setReviewBody] = useState('');
  const detail = useQuery({
    queryKey: ['directory-detail', kind, identifier],
    queryFn: () => loadDetail(kind, identifier),
  });
  const agenda = useQuery({
    queryKey: ['directory', 'venue-upcoming-events', identifier],
    queryFn: ({ signal }) => Directory.venueUpcomingEvents(identifier, signal),
    enabled: kind === 'venue' && detail.isSuccess && Boolean(identifier),
    refetchInterval: 60_000,
  });
  const profiles = useQuery({
    queryKey: ['directory-managed-profiles'],
    queryFn: Directory.managedProfiles,
    enabled: Boolean(token?.trim()),
  });
  const classifieds = useQuery({
    queryKey: ['directory-managed-classifieds'],
    queryFn: Directory.managedClassifieds,
    enabled: Boolean(token?.trim()) && kind === 'profile',
  });
  const reviews = useInfiniteQuery({
    queryKey: ['directory-profile-reviews', identifier],
    queryFn: ({ pageParam }) => Directory.profileReviews(identifier, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: kind === 'profile',
  });
  const reviewEligibility = useQuery({
    queryKey: ['directory-review-eligibility'],
    queryFn: () => Directory.reviewEligibility(),
    enabled: kind === 'profile' && Boolean(token?.trim()),
  });
  const data = useMemo(() => (detail.data ?? {}) as DetailValue, [detail.data]);
  const id = textValue(data.id) ?? identifier;
  const title = textValue(data.name) ?? textValue(data.title) ?? (english ? 'TDF music directory' : 'Directorio musical TDF');
  const description = textValue(data.bio) ?? textValue(data.description);
  const previewImageUrl = kind === 'profile' ? textValue(data.previewImageUrl) : textValue(data.imageUrl);
  const sourceProfile = kind === 'classified' && data.sourceProfile && typeof data.sourceProfile === 'object'
    ? data.sourceProfile as DetailValue
    : undefined;
  const sourceProfileSlug = textValue(sourceProfile?.slug);
  const location = data.location && typeof data.location === 'object' ? data.location as DetailValue : undefined;
  const locations = useMemo(() => arrayValue(data.locations), [data.locations]);
  const selectedProfile = profiles.data?.find((profile) => profile.id === selectedProfileId);
  const profileChoiceRequired = Boolean(token?.trim()) && Boolean(profiles.data?.length) && !selectedProfile;
  const eligibleClassifieds = (classifieds.data ?? []).filter((classified) => classified.authorProfileId === selectedProfileId && classified.status === 'published');
  const eligibleReviews = (reviewEligibility.data ?? []).filter((item) => item.subjectProfile.id === id);
  const selectedReview = eligibleReviews.find((item) => item.interactionId === selectedReviewInteractionId);
  useEffect(() => {
    if (selectedClassifiedId && !eligibleClassifieds.some((classified) => classified.id === selectedClassifiedId)) setSelectedClassifiedId('');
  }, [eligibleClassifieds, selectedClassifiedId]);

  const eventTimeZone = textValue(data.timezone);
  const facts = useMemo(() => {
    const values: Array<[string, string | undefined]> = [
      [(english ? 'City' : 'Ciudad'), textValue(location?.city) ?? textValue(locations[0]?.city)],
      [(english ? 'Experience' : 'Experiencia'), textValue(data.experience)],
      [(english ? 'Credits' : 'Créditos'), textValue(data.creditsSummary)],
      [(english ? 'Starts' : 'Inicio'), dateValue(data.startTime, eventTimeZone, userTimeZone, dateLocale) ?? dateValue(data.startsAt, eventTimeZone, userTimeZone, dateLocale)],
      [(english ? 'Ends' : 'Fin'), dateValue(data.endTime, eventTimeZone, userTimeZone, dateLocale) ?? dateValue(data.endsAt, eventTimeZone, userTimeZone, dateLocale)],
      [(english ? 'Expires' : 'Vence'), textValue(data.expiresAt)],
    ];
    return values.filter((entry): entry is [string, string] => Boolean(entry[1]));
  }, [data, dateLocale, english, eventTimeZone, location?.city, locations, userTimeZone]);

  const contact = useMutation({
    mutationFn: async () => {
      if (!token?.trim()) {
        router.push({ pathname: '/auth', params: { returnTo: `/directory/${kind}/${identifier}` } });
        return null;
      }
      if (!profiles.data?.length) throw new Error((english ? 'Create or manage a public profile before you continue.' : 'Crea o administra un perfil público antes de continuar.'));
      if (!selectedProfile) throw new Error((english ? 'Choose the profile you want to act as.' : 'Elige explícitamente el perfil con el que quieres actuar.'));
      if (kind === 'classified') {
        return Directory.apply(id, {
          applicantProfileId: selectedProfile.id,
          message,
          portfolio: [],
        });
      }
      if (kind !== 'profile') throw new Error((english ? 'Direct contact is available on profiles and listings.' : 'El contacto directo está disponible en perfiles y clasificados.'));
      if (actionMode === 'invite') {
        return Directory.invite({
          senderProfileId: selectedProfile.id,
          targetProfileId: id,
          classifiedId: selectedClassifiedId || undefined,
          message,
        });
      }
      return Directory.contact({
        senderProfileId: selectedProfile.id,
        targetProfileId: id,
        contextKind: 'profile',
        contextId: id,
        message,
      });
    },
    onSuccess: (result) => {
      if (result) {
        const event = kind === 'classified' ? 'directory_application_submitted' : actionMode === 'invite' ? 'directory_invitation_sent' : 'directory_contact_started';
        analytics.capture(event, { platform: 'mobile', entity_id: id });
        Alert.alert(
          kind === 'classified' ? (english ? 'Application sent' : 'Postulación enviada') : actionMode === 'invite' ? (english ? 'Invitation sent' : 'Invitación enviada') : (english ? 'Conversation opened' : 'Conversación abierta'),
          (english ? 'Your private information was not shared automatically.' : 'Tu información privada no se compartió automáticamente.'),
        );
      }
    },
    onError: (error) => Alert.alert((english ? 'We couldn’t complete the action' : 'No pudimos completar la acción'), error instanceof Error ? error.message : (english ? 'Please try again.' : 'Inténtalo nuevamente.')),
  });
  const createReview = useMutation({
    mutationFn: () => {
      if (!selectedReview) throw new Error((english ? 'Choose a verified interaction.' : 'Elige una interacción verificada.'));
      return Directory.createReview({
        interactionId: selectedReview.interactionId,
        authorProfileId: selectedReview.authorProfile.id,
        subjectProfileId: selectedReview.subjectProfile.id,
        rating: reviewRating,
        body: reviewBody.trim() || null,
      });
    },
    onSuccess: async () => {
      setSelectedReviewInteractionId('');
      setReviewRating(5);
      setReviewBody('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['directory-profile-reviews', identifier] }),
        queryClient.invalidateQueries({ queryKey: ['directory-review-eligibility'] }),
        queryClient.invalidateQueries({ queryKey: ['directory-detail', kind, identifier] }),
      ]);
      Alert.alert((english ? 'Review published' : 'Reseña publicada'), (english ? 'The review is linked to a completed, verified interaction.' : 'La reseña quedó vinculada a una interacción completada y verificada.'));
    },
    onError: (error) => Alert.alert((english ? 'We couldn’t publish the review' : 'No pudimos publicar la reseña'), error instanceof Error ? error.message : (english ? 'Please try again.' : 'Inténtalo nuevamente.')),
  });

  if (detail.isLoading) return <SafeAreaView style={[styles.centered, { backgroundColor: colors.canvas }]}><ActivityIndicator color={colors.actionPrimary} /></SafeAreaView>;
  if (detail.isError) return (
    <SafeAreaView style={[styles.centered, { backgroundColor: colors.canvas }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{english ? 'This content is not available' : 'Este contenido no está disponible'}</Text>
      <Text style={{ color: colors.textSecondary }}>{english ? 'It may be paused, expired or awaiting moderation.' : 'Puede estar pausado, vencido o pendiente de moderación.'}</Text>
    </SafeAreaView>
  );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.canvas }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} style={styles.backLink}>
          <Text style={[styles.backLinkText, { color: colors.actionPrimary }]}>← {english ? 'Back to search' : 'Volver a buscar'}</Text>
        </Pressable>
        <Text style={[styles.kind, { color: colors.actionPrimary }]}>{directoryKindLabel(kind, settings?.locale).toUpperCase()}</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
        {previewImageUrl ? <DirectoryPreviewImage kind={kind} imageUrl={previewImageUrl} label={title} /> : null}
        {/* The directory summary has no tickets or attendance; the full event does. */}
        {kind === 'event' && /^[1-9]\d*$/.test(id) ? (
          <Pressable
            accessibilityRole="button"
            style={[styles.primaryButton, { backgroundColor: colors.actionPrimary }]}
            onPress={() => router.push({ pathname: '/eventos/[eventId]', params: { eventId: id } })}
          >
            <Text style={{ color: colors.actionPrimaryContrast, fontWeight: '800' }}>{english ? 'View event and tickets' : 'Ver evento y entradas'}</Text>
          </Pressable>
        ) : null}
        {kind === 'profile' && data.kind === 'studio' && Array.isArray(data.feed) && <View>
          <Text accessibilityRole="header" style={{ color: colors.textPrimary }}>Feed</Text>
          {arrayValue(data.feed).map(post => <View key={textValue(post.id)}>
            <Text style={{ color: colors.textPrimary }}>{textValue(post.caption)}</Text>
            {Array.isArray(post.images) && post.images.filter((file): file is string => typeof file === 'string').map((file, index) =>
              <FeedImage key={file} slug={identifier} file={file} label={english ? `Photo ${index + 1} of ${title}` : `Foto ${index + 1} de ${title}`} />)}
          </View>)}
          {token && profiles.data?.some(p => p.id === id && p.capabilities.edit && p.capabilities.publish) &&
            <Pressable accessibilityRole="link" onPress={() => void Linking.openURL('https://www.tdfrecords.net/directorio/' + encodeURIComponent(identifier))}>
              <Text style={{ color: colors.actionPrimary }}>{english ? 'Manage the Feed on the web' : 'Administrar el Feed en la web'}</Text>
            </Pressable>}
        </View>}
        {sourceProfileSlug ? (
          <Pressable
            accessibilityRole="link"
            style={[styles.secondaryButton, { borderColor: colors.actionPrimary }]}
            onPress={() => router.push(`/directory/profile/${encodeURIComponent(sourceProfileSlug)}`)}
          >
            <Text style={{ color: colors.actionPrimary, fontWeight: '700' }}>{english ? 'View profile' : 'Ver perfil'}</Text>
          </Pressable>
        ) : null}
        {description ? <Text style={[styles.description, { color: colors.textSecondary }]}>{description}</Text> : null}
        {facts.length ? (
          <View style={[styles.panel, { backgroundColor: colors.surfaceRaised, borderColor: colors.borderSubtle }]}>
            {facts.map(([label, value]) => <Text key={label} style={{ color: colors.textPrimary }}><Text style={styles.factLabel}>{label}: </Text>{value}</Text>)}
          </View>
        ) : null}
        {arrayValue(data.professions).length ? (
          <View style={styles.chips}>{arrayValue(data.professions).map((profession) => <Text key={textValue(profession.id)} style={[styles.chip, { backgroundColor: colors.selected, color: colors.textPrimary }]}>{textValue(profession.name)}</Text>)}</View>
        ) : null}
        {kind === 'venue' && (
          <View style={[styles.panel, { backgroundColor: colors.surfaceRaised, borderColor: colors.borderSubtle }]}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>{english ? 'Upcoming events' : 'Próximos eventos'}</Text>
            {agenda.isPending && <ActivityIndicator accessibilityLabel={english ? 'Loading events' : 'Cargando eventos'} color={colors.actionPrimary} />}
            {agenda.isError && <>
              <Text style={{ color: colors.textSecondary }}>{english ? 'We couldn’t update the schedule.' : 'No pudimos actualizar la agenda.'}</Text>
              <Pressable accessibilityRole="button" style={[styles.secondaryButton, { borderColor: colors.border }]} onPress={() => void agenda.refetch()}>
                <Text style={{ color: colors.actionPrimary }}>{english ? 'Retry' : 'Reintentar'}</Text>
              </Pressable>
            </>}
            {agenda.isSuccess && agenda.data.length === 0 && <Text style={{ color: colors.textSecondary }}>{english ? 'No public events scheduled for now.' : 'Por ahora no hay eventos públicos programados.'}</Text>}
            {agenda.isSuccess && agenda.data.map((event) => (
              <Pressable key={event.id} accessibilityRole="link" style={[styles.reviewCard, { borderColor: colors.border }]}
                onPress={() => router.push(`/directory/event/${encodeURIComponent(event.id)}`)}>
                <Text style={{ color: colors.actionPrimary, fontWeight: '700' }}>{event.title}</Text>
                <Text style={{ color: colors.textSecondary }}>{formatEventMoment(event.startTime, { locale: dateLocale, eventTimeZone: event.timezone, userTimeZone })}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {kind !== 'venue' && <InteractionBar kind={kind === 'profile' ? 'directory_profile' : kind} entityKey={id} />}
        {kind === 'profile' ? (
          <ProfileReviewsPanel
            pages={reviews.data?.pages ?? []}
            loading={reviews.isLoading}
            reviewsError={reviews.isError}
            eligibilityError={reviewEligibility.isError}
            hasNextPage={Boolean(reviews.hasNextPage)}
            fetchingNextPage={reviews.isFetchingNextPage}
            fetchNextPage={() => { void reviews.fetchNextPage(); }}
            authenticated={Boolean(token?.trim())}
            eligibleReviews={eligibleReviews}
            selectedInteractionId={selectedReviewInteractionId}
            onSelectInteraction={setSelectedReviewInteractionId}
            rating={reviewRating}
            onSelectRating={setReviewRating}
            body={reviewBody}
            onChangeBody={setReviewBody}
            publishing={createReview.isPending}
            onPublish={() => createReview.mutate()}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          style={[styles.secondaryButton, { borderColor: colors.border }]}
          onPress={() => void shareDirectoryEntry(
            title, sourceProfileSlug ? 'profile' : kind, sourceProfileSlug ?? identifier, textValue(data.canonicalUrl),
          )}
        >
          <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>{english ? 'Share' : 'Compartir'}</Text>
        </Pressable>
        {kind === 'profile' || kind === 'classified' ? (
          <View style={[styles.panel, { backgroundColor: colors.surfaceRaised, borderColor: colors.borderSubtle }]}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>{kind === 'classified' ? (english ? 'Apply' : 'Postularme') : actionMode === 'invite' ? (english ? 'Invite to an opportunity' : 'Invitar a una oportunidad') : (english ? 'Contact' : 'Contactar')}</Text>
            <Text style={{ color: colors.textSecondary }}>{english ? 'Choose the profile you will act as. Your email and phone stay hidden.' : 'Elige explícitamente el perfil con el que actuarás. Tu correo y teléfono permanecen ocultos.'}</Text>
            {token?.trim() && (profiles.data?.length ?? 0) > 0 ? <View style={styles.chips}>{profiles.data?.map((profile) => <ChoiceChip key={profile.id} label={profile.name} selected={profile.id === selectedProfileId} onPress={() => setSelectedProfileId(profile.id)} />)}</View> : null}
            {kind === 'profile' && token?.trim() ? <View style={styles.chips}><ChoiceChip label={english ? 'Contact' : 'Contactar'} selected={actionMode === 'contact'} onPress={() => setActionMode('contact')} /><ChoiceChip label={english ? 'Invite' : 'Invitar'} selected={actionMode === 'invite'} onPress={() => setActionMode('invite')} /></View> : null}
            {kind === 'profile' && actionMode === 'invite' ? <View style={styles.chips}><ChoiceChip label={english ? 'General invitation' : 'Invitación general'} selected={!selectedClassifiedId} onPress={() => setSelectedClassifiedId('')} />{eligibleClassifieds.map((classified) => <ChoiceChip key={classified.id} label={classified.title} selected={classified.id === selectedClassifiedId} onPress={() => setSelectedClassifiedId(classified.id)} />)}</View> : null}
            <TextInput
              accessibilityLabel={english ? 'Private message' : 'Mensaje privado'}
              multiline
              value={message}
              onChangeText={setMessage}
              style={[styles.messageInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
            />
            <Pressable
              accessibilityRole="button"
              disabled={contact.isPending || !message.trim() || profileChoiceRequired}
              style={[styles.primaryButton, { backgroundColor: colors.actionPrimary, opacity: contact.isPending || !message.trim() || profileChoiceRequired ? 0.6 : 1 }]}
              onPress={() => contact.mutate()}
            >
              <Text style={{ color: colors.actionPrimaryContrast, fontWeight: '800' }}>{token?.trim()
                ? (kind === 'classified' ? (english ? 'Send application' : 'Enviar postulación') : actionMode === 'invite' ? (english ? 'Send invitation' : 'Enviar invitación') : (english ? 'Open conversation' : 'Abrir conversación'))
                : (english ? 'Sign in to continue' : 'Iniciar sesión para continuar')}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function ChoiceChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useAppTheme();
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.choiceChip, { borderColor: selected ? colors.actionPrimary : colors.border, backgroundColor: selected ? colors.selected : colors.surface }]}><Text style={{ color: colors.textPrimary, fontWeight: selected ? '800' : '500' }}>{label}</Text></Pressable>;
}

type ReviewPage = Awaited<ReturnType<typeof Directory.profileReviews>>;
type ReviewEligibility = Awaited<ReturnType<typeof Directory.reviewEligibility>>[number];

function ProfileReviewsPanel({
  pages, loading, reviewsError, eligibilityError, hasNextPage, fetchingNextPage, fetchNextPage, authenticated,
  eligibleReviews, selectedInteractionId, onSelectInteraction, rating, onSelectRating,
  body, onChangeBody, publishing, onPublish,
}: {
  pages: ReviewPage[];
  loading: boolean;
  reviewsError: boolean;
  eligibilityError: boolean;
  hasNextPage: boolean;
  fetchingNextPage: boolean;
  fetchNextPage: () => void;
  authenticated: boolean;
  eligibleReviews: ReviewEligibility[];
  selectedInteractionId: string;
  onSelectInteraction: (value: string) => void;
  rating: number;
  onSelectRating: (value: number) => void;
  body: string;
  onChangeBody: (value: string) => void;
  publishing: boolean;
  onPublish: () => void;
}) {
  const { colors } = useAppTheme();
  const english = useOptionalUserSettings()?.locale?.startsWith('en') ?? false;
  const reviews = pages.flatMap((page) => page.items);
  const summary = pages[0]?.summary;
  const validBody = body.trim().length === 0 || (body.trim().length >= 10 && body.length <= 2000);
  return <View style={[styles.panel, { backgroundColor: colors.surfaceRaised, borderColor: colors.borderSubtle }]}>
    <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>{english ? 'Verified reviews' : 'Reseñas verificadas'}</Text>
    <Text style={{ color: colors.textSecondary }}>{summary?.count
      ? (english
        ? `${summary.average?.toFixed(1) ?? '—'} of 5 · ${summary.count} review${summary.count === 1 ? '' : 's'}`
        : `${summary.average?.toFixed(1) ?? '—'} de 5 · ${summary.count} reseña${summary.count === 1 ? '' : 's'}`)
      : (english ? 'No public reviews yet.' : 'Todavía no hay reseñas públicas.')}</Text>
    {loading ? <ActivityIndicator color={colors.actionPrimary} /> : null}
    {reviewsError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{english ? 'We couldn’t load the reviews.' : 'No pudimos cargar las reseñas.'}</Text> : null}
    {reviews.map((review) => <MobileReviewCard key={review.id} review={review} authenticated={authenticated} />)}
    {hasNextPage ? <Pressable accessibilityRole="button" disabled={fetchingNextPage} onPress={fetchNextPage} style={[styles.secondaryButton, { borderColor: colors.border }]}><Text style={{ color: colors.textPrimary, fontWeight: '700' }}>{fetchingNextPage ? (english ? 'Loading…' : 'Cargando…') : (english ? 'See more reviews' : 'Ver más reseñas')}</Text></Pressable> : null}
    {authenticated ? eligibilityError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{english ? 'We couldn’t check your eligible interactions.' : 'No pudimos comprobar tus interacciones elegibles.'}</Text> : eligibleReviews.length ? <View style={styles.reviewForm}>
      <Text accessibilityRole="header" style={[styles.reviewFormTitle, { color: colors.textPrimary }]}>{english ? 'Write a review' : 'Escribir una reseña'}</Text>
      <Text style={{ color: colors.textSecondary }}>{english ? 'Choose the profile you completed the interaction with.' : 'Elige explícitamente el perfil con el que completaste la interacción.'}</Text>
      <View style={styles.chips}>{eligibleReviews.map((item) => <ChoiceChip key={item.interactionId} label={`${item.authorProfile.name} · ${item.interactionKind.replace(/_/g, ' ')}`} selected={selectedInteractionId === item.interactionId} onPress={() => onSelectInteraction(item.interactionId)} />)}</View>
      <Text style={[styles.factLabel, { color: colors.textPrimary }]}>{english ? 'Rating' : 'Calificación'}</Text>
      <View style={styles.chips}>{[1, 2, 3, 4, 5].map((value) => <ChoiceChip key={value} label={`${value} ★`} selected={rating === value} onPress={() => onSelectRating(value)} />)}</View>
      <TextInput accessibilityLabel={english ? 'Optional review comment' : 'Comentario opcional de la reseña'} placeholder={english ? 'Optional comment' : 'Comentario opcional'} placeholderTextColor={colors.textSecondary} multiline maxLength={2000} value={body} onChangeText={onChangeBody} style={[styles.messageInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]} />
      {!validBody ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{english ? 'If you write a comment, use between 10 and 2,000 characters.' : 'Si escribes un comentario, usa entre 10 y 2.000 caracteres.'}</Text> : null}
      <Pressable accessibilityRole="button" disabled={!selectedInteractionId || !validBody || publishing} onPress={onPublish} style={[styles.primaryButton, { backgroundColor: colors.actionPrimary, opacity: !selectedInteractionId || !validBody || publishing ? 0.6 : 1 }]}><Text style={{ color: colors.actionPrimaryContrast, fontWeight: '800' }}>{publishing ? (english ? 'Publishing…' : 'Publicando…') : (english ? 'Publish review' : 'Publicar reseña')}</Text></Pressable>
    </View> : <Text style={{ color: colors.textSecondary }}>{english ? 'You have no completed, verified interaction with this profile waiting for a review.' : 'No tienes una interacción completada y verificada pendiente de reseña con este perfil.'}</Text> : <Text style={{ color: colors.textSecondary }}>{english ? 'Sign in to review after a completed, verified interaction.' : 'Inicia sesión para reseñar después de una interacción completada y verificada.'}</Text>}
  </View>;
}

function MobileReviewCard({ review, authenticated }: { review: ReviewPage['items'][number]; authenticated: boolean }) {
  const { colors } = useAppTheme();
  const english = useOptionalUserSettings()?.locale?.startsWith('en') ?? false;
  const report = useMutation({
    mutationFn: () => Directory.report({ targetKind: 'review', targetId: review.id, reasonCode: 'community-report' }),
    onSuccess: () => Alert.alert((english ? 'Report received' : 'Reporte recibido'), (english ? 'The moderation team can review this review.' : 'El equipo de moderación podrá revisar esta reseña.')),
    onError: () => Alert.alert((english ? 'We couldn’t report it' : 'No pudimos reportarla'), (english ? 'Please try again.' : 'Inténtalo nuevamente.')),
  });
  return <View style={[styles.reviewCard, { borderColor: colors.borderSubtle, backgroundColor: colors.surface }]}>
    <Text style={[styles.factLabel, { color: colors.textPrimary }]}>{review.authorProfile.name}</Text>
    <Text accessibilityLabel={english ? `${review.rating} of 5 stars` : `${review.rating} de 5 estrellas`} style={{ color: colors.actionPrimary }}>{'★'.repeat(review.rating)}{'☆'.repeat(5-review.rating)}</Text>
    {review.body ? <Text style={{ color: colors.textPrimary }}>{review.body}</Text> : null}
    <Text style={{ color: colors.textSecondary }}>{new Date(review.createdAt).toLocaleDateString()} · {english ? 'Verified completed interaction' : 'Interacción completada verificada'}</Text>
    {authenticated ? <Pressable accessibilityRole="button" disabled={report.isPending || report.isSuccess} onPress={() => report.mutate()}><Text style={{ color: colors.textSecondary }}>{report.isSuccess ? (english ? 'Reported' : 'Reportada') : (english ? 'Report review' : 'Reportar reseña')}</Text></Pressable> : null}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  content: { padding: 20, paddingBottom: 48, gap: 16 },
  backLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: 12 },
  backLinkText: { fontSize: 15, fontWeight: '600' },
  kind: { fontSize: 12, letterSpacing: 1.5, fontWeight: '900' },
  title: { fontSize: 31, lineHeight: 37, fontWeight: '900' },
  description: { fontSize: 16, lineHeight: 24 },
  panel: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
  factLabel: { fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, overflow: 'hidden' },
  choiceChip: { minHeight: 42, paddingHorizontal: 12, borderRadius: 21, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { fontSize: 20, fontWeight: '800' },
  reviewForm: { gap: 12, paddingTop: 8 },
  reviewFormTitle: { fontSize: 18, fontWeight: '800' },
  reviewCard: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 7 },
  messageInput: { minHeight: 120, borderWidth: 1, borderRadius: 12, padding: 12, textAlignVertical: 'top' },
  primaryButton: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  secondaryButton: { minHeight: 46, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
