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
const dateValue = (value: unknown, eventTimeZone?: string, userTimeZone?: string): string | undefined => {
  const text = textValue(value);
  if (!text) return undefined;
  return formatEventMoment(text, { locale: 'es', eventTimeZone, userTimeZone, style: 'longDateTime', fallback: text });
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
  const userTimeZone = useOptionalUserSettings()?.timezone;
  const [message, setMessage] = useState('Hola, vi tu perfil en el directorio de TDF y quisiera conversar.');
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
  const title = textValue(data.name) ?? textValue(data.title) ?? 'Directorio musical TDF';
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
      ['Ciudad', textValue(location?.city) ?? textValue(locations[0]?.city)],
      ['Experiencia', textValue(data.experience)],
      ['Créditos', textValue(data.creditsSummary)],
      ['Inicio', dateValue(data.startTime, eventTimeZone, userTimeZone) ?? dateValue(data.startsAt, eventTimeZone, userTimeZone)],
      ['Fin', dateValue(data.endTime, eventTimeZone, userTimeZone) ?? dateValue(data.endsAt, eventTimeZone, userTimeZone)],
      ['Vence', textValue(data.expiresAt)],
    ];
    return values.filter((entry): entry is [string, string] => Boolean(entry[1]));
  }, [data, eventTimeZone, location?.city, locations, userTimeZone]);

  const contact = useMutation({
    mutationFn: async () => {
      if (!token?.trim()) {
        router.push({ pathname: '/auth', params: { returnTo: `/directory/${kind}/${identifier}` } });
        return null;
      }
      if (!profiles.data?.length) throw new Error('Crea o administra un perfil público antes de continuar.');
      if (!selectedProfile) throw new Error('Elige explícitamente el perfil con el que quieres actuar.');
      if (kind === 'classified') {
        return Directory.apply(id, {
          applicantProfileId: selectedProfile.id,
          message,
          portfolio: [],
        });
      }
      if (kind !== 'profile') throw new Error('El contacto directo está disponible en perfiles y clasificados.');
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
        Alert.alert(kind === 'classified' ? 'Postulación enviada' : actionMode === 'invite' ? 'Invitación enviada' : 'Conversación abierta', 'Tu información privada no se compartió automáticamente.');
      }
    },
    onError: (error) => Alert.alert('No pudimos completar la acción', error instanceof Error ? error.message : 'Inténtalo nuevamente.'),
  });
  const createReview = useMutation({
    mutationFn: () => {
      if (!selectedReview) throw new Error('Elige una interacción verificada.');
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
      Alert.alert('Reseña publicada', 'La reseña quedó vinculada a una interacción completada y verificada.');
    },
    onError: (error) => Alert.alert('No pudimos publicar la reseña', error instanceof Error ? error.message : 'Inténtalo nuevamente.'),
  });

  if (detail.isLoading) return <SafeAreaView style={[styles.centered, { backgroundColor: colors.canvas }]}><ActivityIndicator color={colors.actionPrimary} /></SafeAreaView>;
  if (detail.isError) return (
    <SafeAreaView style={[styles.centered, { backgroundColor: colors.canvas }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>Este contenido no está disponible</Text>
      <Text style={{ color: colors.textSecondary }}>Puede estar pausado, vencido o pendiente de moderación.</Text>
    </SafeAreaView>
  );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.canvas }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} style={styles.backLink}>
          <Text style={[styles.backLinkText, { color: colors.actionPrimary }]}>← Volver a buscar</Text>
        </Pressable>
        <Text style={[styles.kind, { color: colors.actionPrimary }]}>{directoryKindLabel(kind).toUpperCase()}</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
        {previewImageUrl ? <DirectoryPreviewImage kind={kind} imageUrl={previewImageUrl} label={title} /> : null}
        {/* The directory summary has no tickets or attendance; the full event does. */}
        {kind === 'event' && /^[1-9]\d*$/.test(id) ? (
          <Pressable
            accessibilityRole="button"
            style={[styles.primaryButton, { backgroundColor: colors.actionPrimary }]}
            onPress={() => router.push({ pathname: '/eventos/[eventId]', params: { eventId: id } })}
          >
            <Text style={{ color: colors.actionPrimaryContrast, fontWeight: '800' }}>Ver evento y entradas</Text>
          </Pressable>
        ) : null}
        {kind === 'profile' && data.kind === 'studio' && Array.isArray(data.feed) && <View>
          <Text accessibilityRole="header" style={{ color: colors.textPrimary }}>Feed</Text>
          {arrayValue(data.feed).map(post => <View key={textValue(post.id)}>
            <Text style={{ color: colors.textPrimary }}>{textValue(post.caption)}</Text>
            {Array.isArray(post.images) && post.images.filter((file): file is string => typeof file === 'string').map((file, index) =>
              <FeedImage key={file} slug={identifier} file={file} label={`Foto ${index + 1} de ${title}`} />)}
          </View>)}
          {token && profiles.data?.some(p => p.id === id && p.capabilities.edit && p.capabilities.publish) &&
            <Pressable accessibilityRole="link" onPress={() => void Linking.openURL('https://www.tdfrecords.net/directorio/' + encodeURIComponent(identifier))}>
              <Text style={{ color: colors.actionPrimary }}>Administrar el Feed en la web</Text>
            </Pressable>}
        </View>}
        {sourceProfileSlug ? (
          <Pressable
            accessibilityRole="link"
            style={[styles.secondaryButton, { borderColor: colors.actionPrimary }]}
            onPress={() => router.push(`/directory/profile/${encodeURIComponent(sourceProfileSlug)}`)}
          >
            <Text style={{ color: colors.actionPrimary, fontWeight: '700' }}>Ver perfil</Text>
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
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>Próximos eventos</Text>
            {agenda.isPending && <ActivityIndicator accessibilityLabel="Cargando eventos" color={colors.actionPrimary} />}
            {agenda.isError && <>
              <Text style={{ color: colors.textSecondary }}>No pudimos actualizar la agenda.</Text>
              <Pressable accessibilityRole="button" style={[styles.secondaryButton, { borderColor: colors.border }]} onPress={() => void agenda.refetch()}>
                <Text style={{ color: colors.actionPrimary }}>Reintentar</Text>
              </Pressable>
            </>}
            {agenda.isSuccess && agenda.data.length === 0 && <Text style={{ color: colors.textSecondary }}>Por ahora no hay eventos públicos programados.</Text>}
            {agenda.isSuccess && agenda.data.map((event) => (
              <Pressable key={event.id} accessibilityRole="link" style={[styles.reviewCard, { borderColor: colors.border }]}
                onPress={() => router.push(`/directory/event/${encodeURIComponent(event.id)}`)}>
                <Text style={{ color: colors.actionPrimary, fontWeight: '700' }}>{event.title}</Text>
                <Text style={{ color: colors.textSecondary }}>{formatEventMoment(event.startTime, { locale: 'es', eventTimeZone: event.timezone, userTimeZone })}</Text>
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
          <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>Compartir</Text>
        </Pressable>
        {kind === 'profile' || kind === 'classified' ? (
          <View style={[styles.panel, { backgroundColor: colors.surfaceRaised, borderColor: colors.borderSubtle }]}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>{kind === 'classified' ? 'Postularme' : actionMode === 'invite' ? 'Invitar a una oportunidad' : 'Contactar'}</Text>
            <Text style={{ color: colors.textSecondary }}>Elige explícitamente el perfil con el que actuarás. Tu correo y teléfono permanecen ocultos.</Text>
            {token?.trim() && (profiles.data?.length ?? 0) > 0 ? <View style={styles.chips}>{profiles.data?.map((profile) => <ChoiceChip key={profile.id} label={profile.name} selected={profile.id === selectedProfileId} onPress={() => setSelectedProfileId(profile.id)} />)}</View> : null}
            {kind === 'profile' && token?.trim() ? <View style={styles.chips}><ChoiceChip label="Contactar" selected={actionMode === 'contact'} onPress={() => setActionMode('contact')} /><ChoiceChip label="Invitar" selected={actionMode === 'invite'} onPress={() => setActionMode('invite')} /></View> : null}
            {kind === 'profile' && actionMode === 'invite' ? <View style={styles.chips}><ChoiceChip label="Invitación general" selected={!selectedClassifiedId} onPress={() => setSelectedClassifiedId('')} />{eligibleClassifieds.map((classified) => <ChoiceChip key={classified.id} label={classified.title} selected={classified.id === selectedClassifiedId} onPress={() => setSelectedClassifiedId(classified.id)} />)}</View> : null}
            <TextInput
              accessibilityLabel="Mensaje privado"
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
              <Text style={{ color: colors.actionPrimaryContrast, fontWeight: '800' }}>{token?.trim() ? (kind === 'classified' ? 'Enviar postulación' : actionMode === 'invite' ? 'Enviar invitación' : 'Abrir conversación') : 'Iniciar sesión para continuar'}</Text>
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
  const reviews = pages.flatMap((page) => page.items);
  const summary = pages[0]?.summary;
  const validBody = body.trim().length === 0 || (body.trim().length >= 10 && body.length <= 2000);
  return <View style={[styles.panel, { backgroundColor: colors.surfaceRaised, borderColor: colors.borderSubtle }]}>
    <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>Reseñas verificadas</Text>
    <Text style={{ color: colors.textSecondary }}>{summary?.count ? `${summary.average?.toFixed(1) ?? '—'} de 5 · ${summary.count} reseña${summary.count === 1 ? '' : 's'}` : 'Todavía no hay reseñas públicas.'}</Text>
    {loading ? <ActivityIndicator color={colors.actionPrimary} /> : null}
    {reviewsError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>No pudimos cargar las reseñas.</Text> : null}
    {reviews.map((review) => <MobileReviewCard key={review.id} review={review} authenticated={authenticated} />)}
    {hasNextPage ? <Pressable accessibilityRole="button" disabled={fetchingNextPage} onPress={fetchNextPage} style={[styles.secondaryButton, { borderColor: colors.border }]}><Text style={{ color: colors.textPrimary, fontWeight: '700' }}>{fetchingNextPage ? 'Cargando…' : 'Ver más reseñas'}</Text></Pressable> : null}
    {authenticated ? eligibilityError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>No pudimos comprobar tus interacciones elegibles.</Text> : eligibleReviews.length ? <View style={styles.reviewForm}>
      <Text accessibilityRole="header" style={[styles.reviewFormTitle, { color: colors.textPrimary }]}>Escribir una reseña</Text>
      <Text style={{ color: colors.textSecondary }}>Elige explícitamente el perfil con el que completaste la interacción.</Text>
      <View style={styles.chips}>{eligibleReviews.map((item) => <ChoiceChip key={item.interactionId} label={`${item.authorProfile.name} · ${item.interactionKind.replace(/_/g, ' ')}`} selected={selectedInteractionId === item.interactionId} onPress={() => onSelectInteraction(item.interactionId)} />)}</View>
      <Text style={[styles.factLabel, { color: colors.textPrimary }]}>Calificación</Text>
      <View style={styles.chips}>{[1, 2, 3, 4, 5].map((value) => <ChoiceChip key={value} label={`${value} ★`} selected={rating === value} onPress={() => onSelectRating(value)} />)}</View>
      <TextInput accessibilityLabel="Comentario opcional de la reseña" placeholder="Comentario opcional" placeholderTextColor={colors.textSecondary} multiline maxLength={2000} value={body} onChangeText={onChangeBody} style={[styles.messageInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]} />
      {!validBody ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>Si escribes un comentario, usa entre 10 y 2.000 caracteres.</Text> : null}
      <Pressable accessibilityRole="button" disabled={!selectedInteractionId || !validBody || publishing} onPress={onPublish} style={[styles.primaryButton, { backgroundColor: colors.actionPrimary, opacity: !selectedInteractionId || !validBody || publishing ? 0.6 : 1 }]}><Text style={{ color: colors.actionPrimaryContrast, fontWeight: '800' }}>{publishing ? 'Publicando…' : 'Publicar reseña'}</Text></Pressable>
    </View> : <Text style={{ color: colors.textSecondary }}>No tienes una interacción completada y verificada pendiente de reseña con este perfil.</Text> : <Text style={{ color: colors.textSecondary }}>Inicia sesión para reseñar después de una interacción completada y verificada.</Text>}
  </View>;
}

function MobileReviewCard({ review, authenticated }: { review: ReviewPage['items'][number]; authenticated: boolean }) {
  const { colors } = useAppTheme();
  const report = useMutation({
    mutationFn: () => Directory.report({ targetKind: 'review', targetId: review.id, reasonCode: 'community-report' }),
    onSuccess: () => Alert.alert('Reporte recibido', 'El equipo de moderación podrá revisar esta reseña.'),
    onError: () => Alert.alert('No pudimos reportarla', 'Inténtalo nuevamente.'),
  });
  return <View style={[styles.reviewCard, { borderColor: colors.borderSubtle, backgroundColor: colors.surface }]}>
    <Text style={[styles.factLabel, { color: colors.textPrimary }]}>{review.authorProfile.name}</Text>
    <Text accessibilityLabel={`${review.rating} de 5 estrellas`} style={{ color: colors.actionPrimary }}>{'★'.repeat(review.rating)}{'☆'.repeat(5-review.rating)}</Text>
    {review.body ? <Text style={{ color: colors.textPrimary }}>{review.body}</Text> : null}
    <Text style={{ color: colors.textSecondary }}>{new Date(review.createdAt).toLocaleDateString()} · Interacción completada verificada</Text>
    {authenticated ? <Pressable accessibilityRole="button" disabled={report.isPending || report.isSuccess} onPress={() => report.mutate()}><Text style={{ color: colors.textSecondary }}>{report.isSuccess ? 'Reportada' : 'Reportar reseña'}</Text></Pressable> : null}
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
