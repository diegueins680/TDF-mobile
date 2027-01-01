import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  SocialV2,
  createSocialRequestKey,
  socialModeQueryKey,
  socialV2ErrorMessage,
  socialV2QueryRoot,
  type SocialV2Me,
  type SocialV2Operation,
  type SocialV2Relationship,
} from '../../api/socialV2';
import { useAppTheme } from '../../theme/ThemeProvider';
import { useUserSettings } from '../../providers/UserSettingsProvider';
import { onboardingLanguage } from '../../localization/onboardingCopy';

// Mirrors tdf-hq-ui SocialWorkspace (web, VITE_SOCIAL_V2_ENABLED): same
// operations, same Spanish copy (plus English when the app language is
// English), consent-based connections instead of the retired one-sided
// "friend" edges.

const SOCIAL_V2_COPY = {
  es: {
    blocked: 'Bloqueado', connected: 'Conexión aceptada', incoming: 'Solicitud recibida', requested: 'Solicitud enviada', following: 'Siguiendo',
    cancel: 'Cancelar', refresh: 'Actualizar',
    unblock: 'Desbloquear', unfollow: 'Dejar de seguir', follow: 'Seguir',
    disconnect: 'Desconectar', disconnectConfirm: (name: string) => `¿Desconectarte de ${name}?`,
    accept: 'Aceptar conexión', cancelRequest: 'Cancelar solicitud', connect: 'Conectar',
    unmute: 'Dejar de silenciar', mute: 'Silenciar',
    block: 'Bloquear', blockConfirm: (name: string) => `¿Bloquear a ${name}? Dejarán de seguirse y de estar conectados.`,
    undismiss: 'Volver a recomendar', dismiss: 'No me interesa',
    preferencesFailed: 'No pudimos guardar tu configuración. Actualiza e inténtalo de nuevo.',
    title: 'Tu comunidad musical',
    intro: 'Encuentra personas con quienes crear, colaborar y compartir música. Cada persona debe aceptar para conectarse.',
    discoverable: 'Mostrar mi perfil en Descubrir',
    personalized: 'Personalizar con mis intereses musicales',
    connectionsTab: (count: number) => `Conexiones (${count})`,
    followingTab: 'Siguiendo', discoverTab: 'Descubrir',
    noConnections: 'Aún no hay conexiones. Cada persona debe aceptar para conectarse.',
    feedIntro: 'Publicaciones de los clubes y personas que sigues, de más recientes a más antiguas.',
    loadingPosts: 'Cargando publicaciones…',
    postsFailed: 'No pudimos cargar las publicaciones. Toca para reintentar.',
    noPosts: 'Sigue artistas o descubre personas para empezar.',
    seeMore: 'Ver más',
    searchingProfiles: 'Buscando perfiles…',
    suggestionsFailed: 'No pudimos cargar las sugerencias. Toca para reintentar.',
    noSuggestions: 'No hay sugerencias nuevas. Puedes actualizar tus intereses o volver más tarde.',
    sharedInterests: 'Intereses musicales compartidos',
    publicProfile: 'Perfil público de la comunidad',
    dateLocale: 'es-EC',
    // Private profiles and follow approval.
    followRequested: 'Pediste seguir este perfil privado. Falta su aprobación.',
    cancelFollowRequest: 'Cancelar solicitud para seguir', requestFollow: 'Solicitar seguir',
    approveFollower: 'Aprobar seguidor', rejectFollower: 'Rechazar seguidor',
    removeFollower: 'Quitar seguidor', removeFollowerConfirm: (name: string) => `¿Quitar a ${name} de tus seguidores?`,
    approve: 'Aprobar', reject: 'Rechazar',
    privateProfile: 'Perfil privado',
    privateOn: 'Tú apruebas quién te sigue. Quien no te sigue solo ve tu nombre y tu foto. Si lo vuelves público, se aprueban las solicitudes pendientes.',
    privateOff: 'Tu perfil es público: cualquiera puede seguirte y ver tus publicaciones. Si lo vuelves privado, conservas a tus seguidores actuales.',
    followRequestsTitle: 'Solicitudes para seguirte', wantsToFollow: 'Quiere seguirte.', followsYou: 'Te sigue.',
  },
  en: {
    blocked: 'Blocked', connected: 'Connection accepted', incoming: 'Request received', requested: 'Request sent', following: 'Following',
    cancel: 'Cancel', refresh: 'Refresh',
    unblock: 'Unblock', unfollow: 'Unfollow', follow: 'Follow',
    disconnect: 'Disconnect', disconnectConfirm: (name: string) => `Disconnect from ${name}?`,
    accept: 'Accept connection', cancelRequest: 'Cancel request', connect: 'Connect',
    unmute: 'Unmute', mute: 'Mute',
    block: 'Block', blockConfirm: (name: string) => `Block ${name}? You’ll stop following each other and will no longer be connected.`,
    undismiss: 'Recommend again', dismiss: 'Not interested',
    preferencesFailed: 'We couldn’t save your settings. Refresh and try again.',
    title: 'Your music community',
    intro: 'Find people to create, collaborate and share music with. Each person must accept before you connect.',
    discoverable: 'Show my profile in Discover',
    personalized: 'Personalize with my music interests',
    connectionsTab: (count: number) => `Connections (${count})`,
    followingTab: 'Following', discoverTab: 'Discover',
    noConnections: 'No connections yet. Each person must accept before you connect.',
    feedIntro: 'Posts from the clubs and people you follow, newest first.',
    loadingPosts: 'Loading posts…',
    postsFailed: 'We couldn’t load the posts. Tap to retry.',
    noPosts: 'Follow artists or discover people to get started.',
    seeMore: 'See more',
    searchingProfiles: 'Finding profiles…',
    suggestionsFailed: 'We couldn’t load the suggestions. Tap to retry.',
    noSuggestions: 'No new suggestions. You can update your interests or come back later.',
    sharedInterests: 'Shared music interests',
    publicProfile: 'Public community profile',
    dateLocale: 'en-US',
    followRequested: 'You asked to follow this private profile. It hasn’t been approved yet.',
    cancelFollowRequest: 'Cancel follow request', requestFollow: 'Request to follow',
    approveFollower: 'Approve follower', rejectFollower: 'Decline follower',
    removeFollower: 'Remove follower', removeFollowerConfirm: (name: string) => `Remove ${name} from your followers?`,
    approve: 'Approve', reject: 'Decline',
    privateProfile: 'Private profile',
    privateOn: 'You approve who follows you. People who don’t follow you see only your name and photo. If you make it public, pending requests are approved.',
    privateOff: 'Your profile is public: anyone can follow you and see your posts. If you make it private, you keep your current followers.',
    followRequestsTitle: 'Requests to follow you', wantsToFollow: 'Wants to follow you.', followsYou: 'Follows you.',
  },
};

type SocialV2Copy = (typeof SOCIAL_V2_COPY)['es'];

const socialV2Copy = (locale?: string | null): SocialV2Copy =>
  SOCIAL_V2_COPY[onboardingLanguage(locale ?? 'es')];

function useSocialV2Copy() {
  const { locale } = useUserSettings();
  return { copy: socialV2Copy(locale), locale };
}

type Tab = 'following' | 'discover' | 'connections';

export const relationshipStatusLabel = (state: SocialV2Relationship, locale?: string | null): string => {
  const copy = socialV2Copy(locale);
  return state.blocked ? copy.blocked
    : state.connected ? copy.connected
      : state.incoming ? copy.incoming
        : state.requested ? copy.requested
          : state.following ? copy.following
            : state.followRequested ? copy.followRequested : '';
};

export function SocialV2RelationshipActions({ partyId, displayName, initial, ownerPartyId, onChanged }: {
  partyId: number;
  displayName: string;
  initial: SocialV2Relationship;
  ownerPartyId: string | null;
  onChanged?: (state: SocialV2Relationship) => void;
}) {
  const { colors } = useAppTheme();
  const { copy, locale } = useSocialV2Copy();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: socialModeQueryKey(ownerPartyId) });
    void qc.invalidateQueries({ queryKey: socialV2QueryRoot(ownerPartyId) });
  };
  const mutation = useMutation<SocialV2Relationship, Error, SocialV2Operation>({
    mutationFn: (operation) => SocialV2.command(partyId, operation, initial.revision, createSocialRequestKey()),
    onSuccess: (state) => {
      setError(null);
      onChanged?.(state);
      // A block or mute can revoke cached eligibility: drop cached v2 results.
      void qc.resetQueries({ queryKey: socialV2QueryRoot(ownerPartyId) });
      void qc.invalidateQueries({ queryKey: socialModeQueryKey(ownerPartyId) });
    },
    onError: (err) => {
      setError(socialV2ErrorMessage(err, locale));
      refresh();
    },
  });
  const action = (label: string, operation: SocialV2Operation, options?: { confirm?: string; primary?: boolean }) => (
    <Pressable
      key={operation}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${displayName}`}
      accessibilityState={{ disabled: mutation.isPending, busy: mutation.isPending }}
      disabled={mutation.isPending}
      onPress={() => {
        if (!options?.confirm) {
          mutation.mutate(operation);
          return;
        }
        Alert.alert(label, options.confirm, [
          { text: copy.cancel, style: 'cancel' },
          { text: label, style: 'destructive', onPress: () => mutation.mutate(operation) },
        ]);
      }}
      style={[
        styles.action,
        { backgroundColor: options?.primary ? colors.actionPrimary : colors.surfaceMuted },
        mutation.isPending && styles.disabled,
      ]}
    >
      <Text maxFontSizeMultiplier={1.5} style={[styles.actionText, { color: options?.primary ? colors.actionPrimaryContrast : colors.textPrimary }]}>
        {label}
      </Text>
    </Pressable>
  );
  const data = initial;
  return (
    <View style={styles.actionsWrap}>
      {error ? (
        <View accessibilityRole="alert" style={styles.errorRow}>
          <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.danger }]}>{error}</Text>
          <Pressable accessibilityRole="button" onPress={() => { setError(null); refresh(); }} style={styles.inlineButton}>
            <Text style={[styles.actionText, { color: colors.actionPrimary }]}>{copy.refresh}</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={styles.actions}>
        {mutation.isPending ? <ActivityIndicator color={colors.actionPrimary} /> : null}
        {data.blocked ? action(copy.unblock, 'unblock') : (
          <>
            {data.following ? action(copy.unfollow, 'unfollow')
              : data.followRequested ? action(copy.cancelFollowRequest, 'unfollow')
                : action(data.private ? copy.requestFollow : copy.follow, 'follow', { primary: true })}
            {data.followRequestIncoming ? action(copy.approveFollower, 'approve', { primary: true }) : null}
            {data.followRequestIncoming ? action(copy.rejectFollower, 'reject') : null}
            {data.followedBy ? action(copy.removeFollower, 'remove', { confirm: copy.removeFollowerConfirm(displayName) }) : null}
            {data.connected ? action(copy.disconnect, 'disconnect', { confirm: copy.disconnectConfirm(displayName) })
              : data.incoming ? action(copy.accept, 'accept', { primary: true })
                : data.requested ? action(copy.cancelRequest, 'disconnect')
                  : action(copy.connect, 'request')}
            {action(data.muted ? copy.unmute : copy.mute, data.muted ? 'unmute' : 'mute')}
            {action(copy.block, 'block', { confirm: copy.blockConfirm(displayName) })}
            {action(data.dismissed ? copy.undismiss : copy.dismiss, data.dismissed ? 'undismiss' : 'dismiss')}
          </>
        )}
      </View>
    </View>
  );
}

// The owner's answer to one waiting request to follow a private profile.
function FollowRequestActions({ partyId, displayName, revision, ownerPartyId }: {
  partyId: number; displayName: string; revision: number; ownerPartyId: string | null;
}) {
  const { colors } = useAppTheme();
  const { copy, locale } = useSocialV2Copy();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: socialModeQueryKey(ownerPartyId) });
    void qc.resetQueries({ queryKey: socialV2QueryRoot(ownerPartyId) });
  };
  const answer = useMutation<SocialV2Relationship, Error, 'approve' | 'reject'>({
    mutationFn: (operation) => SocialV2.command(partyId, operation, revision, createSocialRequestKey()),
    onSuccess: () => { setError(null); refresh(); },
    onError: (err) => { setError(socialV2ErrorMessage(err, locale)); refresh(); },
  });
  const button = (label: string, operation: 'approve' | 'reject') => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${displayName}`}
      accessibilityState={{ disabled: answer.isPending, busy: answer.isPending }}
      disabled={answer.isPending}
      onPress={() => answer.mutate(operation)}
      style={[styles.action, { backgroundColor: operation === 'approve' ? colors.actionPrimary : colors.surfaceMuted }, answer.isPending && styles.disabled]}
    >
      <Text maxFontSizeMultiplier={1.5} style={[styles.actionText, { color: operation === 'approve' ? colors.actionPrimaryContrast : colors.textPrimary }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.actionsWrap}>
      {error ? <Text accessibilityRole="alert" maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.danger }]}>{error}</Text> : null}
      <View style={styles.actions}>
        {button(copy.approve, 'approve')}
        {button(copy.reject, 'reject')}
      </View>
    </View>
  );
}

export function SocialV2Network({ me, ownerPartyId }: { me: SocialV2Me; ownerPartyId: string | null }) {
  const { colors } = useAppTheme();
  const { copy, locale } = useSocialV2Copy();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('connections');
  const root = socialV2QueryRoot(ownerPartyId);
  const feed = useInfiniteQuery({
    queryKey: [...root, 'following'],
    queryFn: ({ pageParam }) => SocialV2.following(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: tab === 'following',
  });
  const discover = useQuery({ queryKey: [...root, 'discover'], queryFn: SocialV2.discover, enabled: tab === 'discover' });
  const preferences = useMutation({
    mutationFn: (value: { discoverable: boolean; personalized: boolean; private?: boolean }) => SocialV2.preferences(value, me.revision),
    onError: () => Alert.alert('Error', copy.preferencesFailed),
    onSettled: () => { void qc.invalidateQueries({ queryKey: socialModeQueryKey(ownerPartyId) }); },
  });
  const posts = feed.isError ? [] : feed.data?.pages.flatMap((page) => page.items) ?? [];
  const tabButton = (key: Tab, label: string) => (
    <Pressable
      key={key}
      accessibilityRole="tab"
      accessibilityState={{ selected: tab === key }}
      onPress={() => setTab(key)}
      style={[styles.tab, { backgroundColor: tab === key ? colors.selected : colors.canvas }]}
    >
      <Text maxFontSizeMultiplier={1.5} style={[styles.tabText, { color: tab === key ? colors.actionPrimary : colors.textSecondary }]}>{label}</Text>
    </Pressable>
  );
  const card = [styles.item, { borderColor: colors.borderSubtle }];
  return (
    <View style={styles.wrap}>
      <Text maxFontSizeMultiplier={1.5} style={[styles.sectionTitle, { color: colors.textPrimary }]} accessibilityRole="header">{copy.title}</Text>
      <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]}>
        {copy.intro}
      </Text>
      <View style={styles.switchRow}>
        <Text maxFontSizeMultiplier={1.5} style={[styles.switchLabel, { color: colors.textPrimary }]}>{copy.discoverable}</Text>
        <Switch
          accessibilityLabel={copy.discoverable}
          value={me.discoverable}
          disabled={preferences.isPending}
          onValueChange={(discoverable) => preferences.mutate({ discoverable, personalized: me.personalized })}
        />
      </View>
      <View style={styles.switchRow}>
        <Text maxFontSizeMultiplier={1.5} style={[styles.switchLabel, { color: colors.textPrimary }]}>{copy.personalized}</Text>
        <Switch
          accessibilityLabel={copy.personalized}
          value={me.personalized}
          disabled={preferences.isPending}
          onValueChange={(personalized) => preferences.mutate({ personalized, discoverable: me.discoverable })}
        />
      </View>
      {me.private !== undefined && me.privateAllowed !== false ? (
        <>
          <View style={styles.switchRow}>
            <Text maxFontSizeMultiplier={1.5} style={[styles.switchLabel, { color: colors.textPrimary }]}>{copy.privateProfile}</Text>
            <Switch
              accessibilityLabel={copy.privateProfile}
              value={me.private}
              disabled={preferences.isPending}
              onValueChange={(hidden) => preferences.mutate({ discoverable: me.discoverable, personalized: me.personalized, private: hidden })}
            />
          </View>
          <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]}>
            {me.private
              ? copy.privateOn
              : copy.privateOff}
          </Text>
        </>
      ) : null}
      {(me.followRequests?.length ?? 0) > 0 ? (
        <View style={styles.wrap}>
          <Text maxFontSizeMultiplier={1.5} style={[styles.sectionTitle, { color: colors.textPrimary }]} accessibilityRole="header">{copy.followRequestsTitle}</Text>
          {me.followRequests?.map((person) => (
            <View key={person.partyId} style={card} accessibilityLabel={person.displayName}>
              <Text maxFontSizeMultiplier={1.5} style={[styles.itemTitle, { color: colors.textPrimary }]}>{person.displayName}</Text>
              <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]}>{copy.wantsToFollow}</Text>
              <FollowRequestActions partyId={person.partyId} displayName={person.displayName} revision={person.revision} ownerPartyId={ownerPartyId} />
            </View>
          ))}
        </View>
      ) : null}
      <View accessibilityRole="tablist" style={[styles.tabs, { borderColor: colors.borderSubtle }]}>
        {tabButton('connections', copy.connectionsTab(me.relationships.length))}
        {tabButton('following', copy.followingTab)}
        {tabButton('discover', copy.discoverTab)}
      </View>

      {tab === 'connections' ? (
        me.relationships.length === 0 ? (
          <Text style={[styles.helper, { color: colors.textSecondary }]}>{copy.noConnections}</Text>
        ) : me.relationships.map((person) => (
          <View key={person.partyId} style={card} accessibilityLabel={person.displayName}>
            <Text maxFontSizeMultiplier={1.5} style={[styles.itemTitle, { color: colors.textPrimary }]}>{person.displayName}</Text>
            {relationshipStatusLabel(person, locale) ? (
              <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]}>{relationshipStatusLabel(person, locale)}</Text>
            ) : null}
            {person.followRequestIncoming ? <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]}>{copy.wantsToFollow}</Text> : null}
            {person.followedBy ? <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]}>{copy.followsYou}</Text> : null}
            <SocialV2RelationshipActions partyId={person.partyId} displayName={person.displayName} initial={person} ownerPartyId={ownerPartyId} />
          </View>
        ))
      ) : null}

      {tab === 'following' ? (
        <>
          <Text style={[styles.helper, { color: colors.textSecondary }]}>{copy.feedIntro}</Text>
          {feed.isPending ? <Text accessibilityLiveRegion="polite" style={[styles.helper, { color: colors.textSecondary }]}>{copy.loadingPosts}</Text> : null}
          {feed.isError ? (
            <Pressable accessibilityRole="button" onPress={() => { void feed.refetch(); }}>
              <Text style={[styles.helper, { color: colors.danger }]}>{copy.postsFailed}</Text>
            </Pressable>
          ) : null}
          {!feed.isPending && !feed.isError && posts.length === 0 ? (
            <Text style={[styles.helper, { color: colors.textSecondary }]}>{copy.noPosts}</Text>
          ) : null}
          {posts.map((post) => (
            <View key={post.postId} style={card}>
              <Text maxFontSizeMultiplier={1.5} style={[styles.itemTitle, { color: colors.textPrimary }]}>{post.title ?? post.authorName}</Text>
              <Text maxFontSizeMultiplier={1.5} style={[styles.meta, { color: colors.textSecondary }]}>
                {post.authorName} · {new Date(post.publishedAt).toLocaleString(copy.dateLocale)}
              </Text>
              <Text maxFontSizeMultiplier={1.5} style={{ color: colors.textPrimary }}>{post.content}</Text>
            </View>
          ))}
          {feed.hasNextPage ? (
            <Pressable accessibilityRole="button" disabled={feed.isFetchingNextPage} onPress={() => { void feed.fetchNextPage(); }} style={styles.inlineButton}>
              <Text style={[styles.actionText, { color: colors.actionPrimary }]}>{copy.seeMore}</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}

      {tab === 'discover' ? (
        <>
          {discover.isPending ? <Text accessibilityLiveRegion="polite" style={[styles.helper, { color: colors.textSecondary }]}>{copy.searchingProfiles}</Text> : null}
          {discover.isError ? (
            <Pressable accessibilityRole="button" onPress={() => { void discover.refetch(); }}>
              <Text style={[styles.helper, { color: colors.danger }]}>{copy.suggestionsFailed}</Text>
            </Pressable>
          ) : null}
          {discover.data?.items.length === 0 ? (
            <Text style={[styles.helper, { color: colors.textSecondary }]}>{copy.noSuggestions}</Text>
          ) : null}
          {!discover.isError && discover.data?.items.map((person) => (
            <View key={person.partyId} style={card} accessibilityLabel={person.displayName}>
              <Text maxFontSizeMultiplier={1.5} style={[styles.itemTitle, { color: colors.textPrimary }]}>{person.displayName}</Text>
              <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]}>
                {person.reason === 'shared_interests' ? copy.sharedInterests : copy.publicProfile}
              </Text>
              <SocialV2RelationshipActions partyId={person.partyId} displayName={person.displayName} initial={person.relationship} ownerPartyId={ownerPartyId} />
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  sectionTitle: { fontSize: 17, fontWeight: '800' },
  helper: { fontSize: 13 },
  meta: { fontSize: 12 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  switchLabel: { flex: 1, flexShrink: 1 },
  tabs: { flexDirection: 'row', borderRadius: 10, overflow: 'hidden', borderWidth: 1 },
  tab: { flex: 1, paddingVertical: 10, minHeight: 44, justifyContent: 'center' },
  tabText: { textAlign: 'center', fontWeight: '700', fontSize: 13 },
  item: { borderWidth: 1, padding: 12, borderRadius: 10, gap: 6 },
  itemTitle: { fontSize: 15, fontWeight: '700' },
  actionsWrap: { gap: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  action: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, justifyContent: 'center' },
  actionText: { fontWeight: '700', fontSize: 12 },
  inlineButton: { minHeight: 44, justifyContent: 'center' },
  errorRow: { gap: 4 },
  disabled: { opacity: 0.6 },
});
