import { useState, useMemo } from 'react';
import { ActivityIndicator, Button, FlatList, View, Text, TouchableOpacity, StyleSheet, Alert, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { Social } from '../../src/api/social';
import { isSocialLegacyRetiredError, resolveSocialMode, socialModeQueryKey } from '../../src/api/socialV2';
import { SocialV2Network } from '../../src/features/social/SocialV2Network';
import { PartySelector, type PartySelectorOption } from '../../src/components/PartySelector';
import { FanArtists } from '../../src/api/fanArtists';
import type { FanArtist, FanArtistFollow, PartyFollow } from '../../src/types';
import { useAuth } from '../../src/providers/AuthProvider';
import { useAnalytics } from '../../src/analytics/AnalyticsProvider';
import { useAppTheme } from '../../src/theme/ThemeProvider';
import { useUserSettings } from '../../src/providers/UserSettingsProvider';
import { impactMedium } from '../../src/utils/haptics';
import { recordFirstValueCompletion } from '../../src/lib/firstValueCompletion';
import { usePartyOwnership } from '../../src/hooks/usePartyOwnership';
import { useSessionOwnership } from '../../src/hooks/useSessionOwnership';
import { useToast } from '../../src/hooks/useToast';
import { Toast } from '../../src/components/Toast';

type TabKey = 'following' | 'followers';

const isPositivePartyId = (value: number): boolean =>
  Number.isSafeInteger(value) && value > 0;

// "2026-11-20" is a calendar day, not an instant: format it in UTC so it does
// not slip to the previous day west of Greenwich.
function formatSince(value: string, locale: string): string {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const parsed = new Date(dateOnly ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(parsed.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric', month: 'short', year: 'numeric', ...(dateOnly ? { timeZone: 'UTC' } : {}),
    }).format(parsed);
  } catch {
    return value;
  }
}

export default function SocialScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { colors } = useAppTheme();
  const analytics = useAnalytics();
  const { token, partyId: effectivePartyId, loading } = useAuth();
  const ownsParty = usePartyOwnership(effectivePartyId);
  const captureSession = useSessionOwnership(effectivePartyId, token);
  const { locale } = useUserSettings();
  const english = locale.startsWith('en');

  const [activeTab, setActiveTab] = useState<TabKey>('following');
  const [foundPerson, setFoundPerson] = useState<PartySelectorOption | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const toast = useToast();
  const showToast = toast.show;
  const hasToken = Boolean(token?.trim());
  const canUseSocial = !loading && hasToken;

  // Runtime gate: the server decides whether social v2 is live (GET /social/v2/me).
  // Legacy reads/writes are used only while v2 is not active yet.
  const modeQuery = useQuery({
    queryKey: socialModeQueryKey(effectivePartyId),
    queryFn: resolveSocialMode,
    enabled: canUseSocial,
    retry: 1,
  });
  const socialMode = modeQuery.isError ? 'error' : modeQuery.data?.mode ?? 'pending';
  const v2Profile = !modeQuery.isError && modeQuery.data?.mode === 'v2' ? modeQuery.data.me : null;
  const usesLegacyLists = socialMode === 'legacy' || socialMode === 'paused';
  const legacyWritesOpen = socialMode === 'legacy';

  const followersQuery = useQuery({
    queryKey: ['social-followers'],
    queryFn: Social.listFollowers,
    enabled: canUseSocial && usesLegacyLists
  });
  const followingQuery = useQuery({
    queryKey: ['social-following'],
    queryFn: Social.listFollowing,
    enabled: canUseSocial && usesLegacyLists
  });
  const artistCandidatesQuery = useQuery({
    queryKey: ['onboarding', 'artist-candidates', effectivePartyId],
    queryFn: FanArtists.list,
    enabled: canUseSocial,
    retry: 1,
  });
  const artistFollowsQuery = useQuery({
    queryKey: ['fan-artist-follows', effectivePartyId],
    queryFn: FanArtists.listFollows,
    enabled: canUseSocial,
    retry: 1,
  });
  const followedArtistIds = new Set(artistFollowsQuery.data?.map(follow => follow.ffArtistId) ?? []);
  const followsAnArtist = followedArtistIds.size > 0;
  // Never suggest the member's own artist profile. The three suggestions are
  // chosen once the follows are known and then kept, so a row that was just
  // followed stays in place showing "Siguiendo".
  const followsKnown = !artistFollowsQuery.isLoading;
  const suggestionIds = useMemo(() => {
    const own = Number(effectivePartyId);
    const candidates = (artistCandidatesQuery.data ?? []).filter(artist => artist.apArtistId !== own);
    if (!followsKnown) return candidates.slice(0, 3).map(artist => artist.apArtistId);
    const followed = new Set(artistFollowsQuery.data?.map(follow => follow.ffArtistId) ?? []);
    return [...candidates.filter(a => !followed.has(a.apArtistId)), ...candidates.filter(a => followed.has(a.apArtistId))]
      .slice(0, 3).map(artist => artist.apArtistId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows are read once, when first known
  }, [artistCandidatesQuery.data, effectivePartyId, followsKnown]);
  const artistSuggestions = suggestionIds
    .map(id => artistCandidatesQuery.data?.find(artist => artist.apArtistId === id))
    .filter((artist): artist is NonNullable<typeof artist> => Boolean(artist));

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        modeQuery.refetch(),
        followersQuery.refetch(),
        followingQuery.refetch(),
        artistCandidatesQuery.refetch(),
        artistFollowsQuery.refetch(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['social-followers'] });
    qc.invalidateQueries({ queryKey: ['social-following'] });
  };

  const handleLegacyWriteError = (err: unknown, fallback: string) => {
    if (isSocialLegacyRetiredError(err)) {
      // The server retired legacy friend writes (410): switch this screen to v2.
      qc.invalidateQueries({ queryKey: socialModeQueryKey(effectivePartyId) });
      Alert.alert(english ? 'Social view updated' : 'Vista social actualizada', err.message);
      return;
    }
    Alert.alert('Error', err instanceof Error ? err.message : fallback);
  };

  const followMutation = useMutation<void, Error, { targetId: number; ownerPartyId: string }>({
    mutationFn: async ({ targetId }) => {
      if (!canUseSocial) throw new Error(english ? 'Sign in to update your network.' : 'Inicia sesión para actualizar tu red.');
      if (!isPositivePartyId(targetId)) throw new Error(english ? 'We couldn’t recognize that profile.' : 'No pudimos reconocer ese perfil.');
      await Social.addFriend(targetId);
    },
    onSuccess: (_data, { ownerPartyId }) => {
      if (!ownsParty(ownerPartyId)) return;
      invalidateAll();
      void impactMedium();
      showToast(english ? 'You now follow this person.' : 'Ahora sigues a esta persona.');
    },
    onError: (err, { ownerPartyId }) => {
      if (!ownsParty(ownerPartyId)) return;
      handleLegacyWriteError(err, english ? 'We couldn’t follow this person.' : 'No pudimos seguir a esta persona.');
    }
  });

  const artistFollowMutation = useMutation<FanArtistFollow, Error, { artist: FanArtist; ownerPartyId: string; stillOwnsSession: () => boolean }>({
    mutationFn: async ({ artist, ownerPartyId, stillOwnsSession }) => {
      if (!stillOwnsSession() || !ownsParty(ownerPartyId)) throw new Error(english ? 'Your session changed. Try again.' : 'Tu sesión cambió. Intenta de nuevo.');
      return FanArtists.follow(artist.apArtistId);
    },
    onSuccess: (follow, { artist, ownerPartyId, stillOwnsSession }) => {
      if (!stillOwnsSession() || !ownsParty(ownerPartyId)) return;
      qc.setQueryData<FanArtistFollow[]>(['fan-artist-follows', ownerPartyId], current => [
        ...(current ?? []).filter(row => row.ffArtistId !== follow.ffArtistId), follow,
      ]);
      void qc.invalidateQueries({ queryKey: ['fan-artist-follows', ownerPartyId] });
      void impactMedium();
      analytics.capture('artist_followed', { platform: 'mobile', artist_id: String(artist.apArtistId) });
      void recordFirstValueCompletion(
        ownerPartyId,
        'artist_followed',
        () => stillOwnsSession() && ownsParty(ownerPartyId),
        analytics,
      );
    },
    onError: (error, { ownerPartyId, stillOwnsSession }) => {
      if (!stillOwnsSession() || !ownsParty(ownerPartyId)) return;
      Alert.alert(
        english ? 'Could not follow artist' : 'No pudimos seguir al artista',
        error instanceof Error ? error.message : (english ? 'Try again.' : 'Intenta de nuevo.'),
      );
    },
  });

  const unfollowMutation = useMutation<void, Error, number>({
    mutationFn: (targetId: number) => {
      if (!canUseSocial) {
        throw new Error(english ? 'Sign in to update your network.' : 'Inicia sesión para actualizar tu red.');
      }
      if (!isPositivePartyId(targetId)) throw new Error(english ? 'We couldn’t recognize that profile.' : 'No pudimos reconocer ese perfil.');
      return Social.removeFriend(targetId);
    },
    onSuccess: (_data, targetId) => {
      invalidateAll();
      void impactMedium();
      analytics.capture('artist_unfollowed', { platform: 'mobile', target_party_id: targetId });
      showToast(english ? 'You unfollowed this person.' : 'Dejaste de seguir a esta persona.');
    },
    onError: (err) => {
      handleLegacyWriteError(err, english ? 'We couldn’t update your connections.' : 'No pudimos actualizar tus conexiones.');
    }
  });

  const tabData: Record<TabKey, { data?: PartyFollow[]; empty: string }> = {
    following: { data: followingQuery.data, empty: english ? 'You don’t follow anyone yet.' : 'No sigues a nadie todavía.' },
    followers: { data: followersQuery.data, empty: english ? 'You don’t have followers yet.' : 'Aún no tienes seguidores.' },
  };

  const activeData = tabData[activeTab].data ?? [];
  const foundPersonFollowed = foundPerson != null
    && (followingQuery.data?.some((follow) => follow.pfFollowingId === foundPerson.partyId) ?? false);

  const renderItem = ({ item }: { item: PartyFollow }) => {
    const targetId = activeTab === 'followers' ? item.pfFollowerId : item.pfFollowingId;
    const label = (activeTab === 'followers' ? item.pfFollowerName : item.pfFollowingName)
      ?? (english ? 'Profile unavailable' : 'Perfil no disponible');
    const isFollowing = followingQuery.data?.some((f) => f.pfFollowingId === targetId) ?? false;
    return (
      <View style={[styles.item, { borderColor: colors.borderSubtle }]} accessibilityRole="summary" accessibilityLabel={label}>
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={1.5} style={[styles.itemTitle, { color: colors.textPrimary }]}>{label}</Text>
          <Text maxFontSizeMultiplier={1.5} style={[styles.itemMeta, { color: colors.textSecondary }]}>{english ? 'Since' : 'Desde'} {formatSince(item.pfStartedAt, locale)}</Text>
          {item.pfViaNfc && <Text maxFontSizeMultiplier={1.5} style={[styles.tag, { color: colors.actionPrimary }]}>{english ? 'NFC exchange' : 'Intercambio NFC'}</Text>}
        </View>
        {!legacyWritesOpen ? null : activeTab === 'followers' ? (
          isFollowing ? (
            <View style={[styles.followingBadge, { backgroundColor: colors.surfaceMuted }]} accessibilityRole="text" accessibilityLabel={english ? 'Already following' : 'Ya lo sigues'}>
              <Text maxFontSizeMultiplier={1.5} style={[styles.followingBadgeText, { color: colors.success }]}>{english ? 'Already following' : 'Ya lo sigues'}</Text>
            </View>
          ) : (
            <TouchableOpacity
              style={[
                styles.primaryButton,
                { backgroundColor: colors.actionPrimary, paddingHorizontal: 12, paddingVertical: 10 },
                (!canUseSocial || followMutation.isPending) && styles.buttonDisabled
              ]}
              onPress={() => effectivePartyId && followMutation.mutate({ targetId, ownerPartyId: effectivePartyId })}
              disabled={!canUseSocial || followMutation.isPending}
              accessibilityRole="button"
              accessibilityLabel={english ? `Follow ${label}` : `Seguir a ${label}`}
              accessibilityState={{ busy: followMutation.isPending, disabled: !canUseSocial || followMutation.isPending }}
            >
              {followMutation.isPending ? (
                <ActivityIndicator color={colors.actionPrimaryContrast} />
              ) : (
                <Text maxFontSizeMultiplier={1.5} style={[styles.primaryButtonText, { color: colors.actionPrimaryContrast }]}>{english ? 'Follow' : 'Seguir'}</Text>
              )}
            </TouchableOpacity>
          )
        ) : (
          <TouchableOpacity
            style={[
              styles.secondaryButton,
              { backgroundColor: colors.surfaceMuted },
              (!canUseSocial || unfollowMutation.isPending) && styles.buttonDisabled
            ]}
            onPress={() => {
              Alert.alert(
                english ? 'Unfollow' : 'Dejar de seguir',
                english ? `Unfollow ${label}?` : `¿Dejar de seguir a ${label}?`,
                [
                  { text: english ? 'Cancel' : 'Cancelar', style: 'cancel' },
                  { text: english ? 'Unfollow' : 'Dejar de seguir', style: 'destructive', onPress: () => unfollowMutation.mutate(targetId) },
                ],
              );
            }}
            disabled={!canUseSocial || unfollowMutation.isPending}
            accessibilityRole="button"
            accessibilityLabel={english ? `Unfollow ${label}` : `Dejar de seguir a ${label}`}
            accessibilityState={{ busy: unfollowMutation.isPending, disabled: !canUseSocial || unfollowMutation.isPending }}
          >
            {unfollowMutation.isPending ? (
              <ActivityIndicator color={colors.textPrimary} />
            ) : (
              <Text maxFontSizeMultiplier={1.5} style={[styles.secondaryButtonText, { color: colors.textPrimary }]}>{english ? 'Unfollow' : 'Dejar de seguir'}</Text>
            )}
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const showList = canUseSocial && usesLegacyLists && !followersQuery.isLoading && !followingQuery.isLoading && activeData.length > 0;

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.canvas }]}>
    <FlatList
      data={showList ? activeData : []}
      keyExtractor={(item) => `${activeTab}-${item.pfFollowerId}-${item.pfFollowingId}`}
      renderItem={renderItem}
      contentContainerStyle={styles.wrap}
      // A tap on a search result must select it, not only close the keyboard.
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.actionPrimary} colors={[colors.actionPrimary]} />
      }
      ListHeaderComponent={
        <>
          {canUseSocial && v2Profile && <Button title={english ? 'Explore my music network in 3D' : 'Explorar mi red musical en 3D'} onPress={() => router.push('/musicNeighborhood')}/>}
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <Text maxFontSizeMultiplier={1.5} style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header">{english ? 'Follow' : 'Seguir'}</Text>
            <Text maxFontSizeMultiplier={1.5} style={[styles.subtitle, { color: colors.textSecondary }]}>
              {english
                ? 'See who you follow and who follows you. To follow artists, open an event or artist profile and tap Follow.'
                : 'Consulta a quién sigues y quién te sigue. Para seguir artistas, entra a un evento o perfil de artista y toca Seguir.'}
            </Text>
            {effectivePartyId ? null : (
              <View style={styles.badges}>
                <Text maxFontSizeMultiplier={1.5} style={[styles.badge, { backgroundColor: colors.surfaceMuted, color: colors.actionPrimary }]}>{english ? 'Sign in' : 'Inicia sesión'}</Text>
              </View>
            )}
            {loading ? (
              <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">{english ? 'Loading access…' : 'Cargando acceso…'}</Text>
            ) : !hasToken ? (
              <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">{english ? 'Restricted access. Request permissions to load your network.' : 'Acceso restringido. Solicita permisos para cargar tu red.'}</Text>
            ) : null}
          </View>

          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            <Text maxFontSizeMultiplier={1.5} style={[styles.sectionTitle, { color: colors.textPrimary }]} accessibilityRole="header">
              {followsAnArtist
                ? (english ? 'More artists to follow' : 'Más artistas para seguir')
                : (english ? 'Start by following an artist' : 'Empieza siguiendo a un artista')}
            </Text>
            <Text maxFontSizeMultiplier={1.5} style={[styles.subtitle, { color: colors.textSecondary }]}>
              {followsAnArtist
                ? (english ? 'Follow them to hear about their next dates.' : 'Síguelos para enterarte de sus próximas fechas.')
                : (english ? 'Choose one now, or save an upcoming event instead.' : 'Elige uno ahora o guarda un próximo evento.')}
            </Text>
            {artistCandidatesQuery.isLoading ? (
              <Text style={[styles.helper, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
                {english ? 'Loading artists…' : 'Cargando artistas…'}
              </Text>
            ) : (artistCandidatesQuery.isError || artistSuggestions.length === 0) ? (
              <Text style={[styles.helper, { color: colors.textSecondary }]} accessibilityRole="alert">
                {english ? 'Artists are unavailable right now. You can still save an event.' : 'Los artistas no están disponibles ahora. Aún puedes guardar un evento.'}
              </Text>
            ) : (
              artistSuggestions.map((artist) => {
                const followed = followedArtistIds.has(artist.apArtistId);
                return (
                  <View key={String(artist.apArtistId)} style={[styles.discoveryRow, { borderColor: colors.borderSubtle }]}>
                    <Text style={[styles.itemTitle, styles.discoveryName, { color: colors.textPrimary }]}>{artist.apDisplayName}</Text>
                    <TouchableOpacity
                      style={[styles.primaryButton, { backgroundColor: colors.actionPrimary }, followed && styles.buttonDisabled]}
                      onPress={() => effectivePartyId && artistFollowMutation.mutate({ artist, ownerPartyId: effectivePartyId, stillOwnsSession: captureSession() })}
                      disabled={followed || artistFollowsQuery.isLoading || artistFollowMutation.isPending}
                      accessibilityRole="button"
                      accessibilityLabel={`${followed ? (english ? 'Following' : 'Siguiendo a') : (english ? 'Follow' : 'Seguir a')} ${artist.apDisplayName}`}
                      accessibilityState={{ disabled: followed || artistFollowsQuery.isLoading || artistFollowMutation.isPending, busy: artistFollowMutation.isPending }}
                    >
                      <Text style={[styles.primaryButtonText, { color: colors.actionPrimaryContrast }]}>
                        {followed ? (english ? 'Following' : 'Siguiendo') : (english ? 'Follow' : 'Seguir')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
            <TouchableOpacity
              style={[styles.secondaryButton, styles.eventFallbackButton, { backgroundColor: colors.surfaceMuted }]}
              onPress={() => router.push('/(tabs)/events')}
              accessibilityRole="button"
            >
              <Text style={[styles.secondaryButtonText, { color: colors.textPrimary }]}>
                {english ? 'View upcoming events' : 'Ver próximos eventos'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
            {v2Profile ? (
              <SocialV2Network me={v2Profile} ownerPartyId={effectivePartyId ?? null} />
            ) : socialMode === 'error' ? (
              <Text accessibilityRole="alert">{english ? 'We couldn’t check the social network status. Refresh to try again.' : 'No se pudo comprobar el estado de la red social. Actualiza para volver a intentarlo.'}</Text>
            ) : socialMode === 'pending' ? (
              <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">{english ? 'Loading connections…' : 'Cargando conexiones…'}</Text>
            ) : (
            <>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]} accessibilityRole="header">
              {english ? 'Your network of people' : 'Tu red de personas'}
            </Text>
            {socialMode === 'paused' ? (
              <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]} accessibilityRole="alert">
                {english
                  ? 'We’re updating the social network. For now you can only view your connections; try again in a few minutes.'
                  : 'Estamos actualizando la red social. Por ahora solo puedes consultar tus conexiones; vuelve a intentarlo en unos minutos.'}
              </Text>
            ) : null}
            {legacyWritesOpen && canUseSocial && effectivePartyId ? (
              <View style={styles.peopleSearch}>
                <PartySelector
                  value={foundPerson}
                  onChange={setFoundPerson}
                  context="social_connection"
                  label={english ? 'Find people' : 'Buscar personas'}
                />
                {!foundPerson ? null : foundPersonFollowed ? (
                  <View style={[styles.followingBadge, { backgroundColor: colors.surfaceMuted }]} accessibilityRole="text" accessibilityLabel={english ? `You already follow ${foundPerson.displayName}` : `Ya sigues a ${foundPerson.displayName}`}>
                    <Text maxFontSizeMultiplier={1.5} style={[styles.followingBadgeText, { color: colors.success }]}>{english ? 'Already following' : 'Ya lo sigues'}</Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[styles.primaryButton, { backgroundColor: colors.actionPrimary }, followMutation.isPending && styles.buttonDisabled]}
                    onPress={() => followMutation.mutate(
                      { targetId: foundPerson.partyId, ownerPartyId: effectivePartyId },
                      { onSuccess: () => setFoundPerson(null) },
                    )}
                    disabled={followMutation.isPending}
                    accessibilityRole="button"
                    accessibilityLabel={english ? `Follow ${foundPerson.displayName}` : `Seguir a ${foundPerson.displayName}`}
                    accessibilityState={{ busy: followMutation.isPending, disabled: followMutation.isPending }}
                  >
                    {followMutation.isPending ? (
                      <ActivityIndicator color={colors.actionPrimaryContrast} />
                    ) : (
                      <Text maxFontSizeMultiplier={1.5} style={[styles.primaryButtonText, { color: colors.actionPrimaryContrast }]}>
                        {english ? `Follow ${foundPerson.displayName}` : `Seguir a ${foundPerson.displayName}`}
                      </Text>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            ) : null}
            <View style={[styles.tabs, { borderColor: colors.borderSubtle }]}>
              <TouchableOpacity
                style={[styles.tab, { backgroundColor: colors.canvas }, activeTab === 'following' && [styles.tabActive, { backgroundColor: colors.selected }]]}
                onPress={() => setActiveTab('following')}
                accessibilityRole="tab"
                accessibilityLabel={english ? `Following, ${followingQuery.data?.length ?? 0} ${(followingQuery.data?.length ?? 0) === 1 ? 'connection' : 'connections'}` : `Siguiendo, ${followingQuery.data?.length ?? 0} conexiones`}
                accessibilityState={{ selected: activeTab === 'following' }}
              >
                <Text maxFontSizeMultiplier={1.5} style={[styles.tabText, { color: colors.textSecondary }, activeTab === 'following' && [styles.tabTextActive, { color: colors.actionPrimary }]]}>
                  {english ? 'Following' : 'Siguiendo'} ({followingQuery.data?.length ?? 0})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tab, { backgroundColor: colors.canvas }, activeTab === 'followers' && [styles.tabActive, { backgroundColor: colors.selected }]]}
                onPress={() => setActiveTab('followers')}
                accessibilityRole="tab"
                accessibilityLabel={english ? `Followers, ${followersQuery.data?.length ?? 0} ${(followersQuery.data?.length ?? 0) === 1 ? 'connection' : 'connections'}` : `Seguidores, ${followersQuery.data?.length ?? 0} conexiones`}
                accessibilityState={{ selected: activeTab === 'followers' }}
              >
                <Text maxFontSizeMultiplier={1.5} style={[styles.tabText, { color: colors.textSecondary }, activeTab === 'followers' && [styles.tabTextActive, { color: colors.actionPrimary }]]}>
                  {english ? 'Followers' : 'Seguidores'} ({followersQuery.data?.length ?? 0})
                </Text>
              </TouchableOpacity>
            </View>

            {!showList ? (
              !canUseSocial ? (
                <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
                  {loading
                    ? (english ? 'Loading access…' : 'Cargando acceso…')
                    : (english ? 'Restricted access to view your connections.' : 'Acceso restringido para ver tus conexiones.')}
                </Text>
              ) : (followersQuery.isLoading || followingQuery.isLoading) ? (
                <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">{english ? 'Loading connections…' : 'Cargando conexiones…'}</Text>
              ) : activeData.length === 0 ? (
                <Text maxFontSizeMultiplier={1.5} style={[styles.helper, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">{tabData[activeTab].empty}</Text>
              ) : null
            ) : null}
            </>
            )}
          </View>
        </>
      }
      ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
    />
    <Toast opacity={toast.opacity} message={toast.message} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  wrap: { padding: 16, gap: 12 },
  card: { borderRadius: 12, borderWidth: 1, padding: 14, gap: 10 },
  title: { fontSize: 20, fontWeight: '800' },
  sectionTitle: { fontSize: 17, fontWeight: '800' },
  subtitle: { lineHeight: 20 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  badge: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20, fontWeight: '700' },
  helper: { fontSize: 13 },
  primaryButton: { minHeight: 44, paddingVertical: 12, paddingHorizontal: 12, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { fontWeight: '700' },
  tabs: { flexDirection: 'row', borderRadius: 10, overflow: 'hidden', borderWidth: 1 },
  tab: { flex: 1, paddingVertical: 10 },
  tabActive: {},
  tabText: { textAlign: 'center', fontWeight: '700', fontSize: 13 },
  tabTextActive: {},
  list: { gap: 10, marginTop: 10 },
  item: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, padding: 12, borderRadius: 10 },
  itemTitle: { fontSize: 15, fontWeight: '700' },
  itemMeta: { fontSize: 12, marginTop: 2 },
  tag: { fontSize: 12, marginTop: 4, fontWeight: '700' },
  secondaryButton: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 },
  eventFallbackButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  discoveryName: { flex: 1, flexShrink: 1 },
  discoveryRow: { minHeight: 52, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderWidth: 1, borderRadius: 10, padding: 10 },
  secondaryButtonText: { fontWeight: '700', fontSize: 12 },
  followingBadge: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 },
  followingBadgeText: { fontWeight: '700', fontSize: 12 },
  buttonDisabled: { opacity: 0.6 },
  peopleSearch: { gap: 8 },
  errorText: { fontSize: 12 }
});
