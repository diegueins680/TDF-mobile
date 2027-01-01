import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, Image, TouchableOpacity, ScrollView, StyleSheet, RefreshControl, Linking } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../src/providers/AuthProvider';
import { useAppTheme } from '../src/theme/ThemeProvider';

import { Artists, type ArtistFollower } from '../src/api/artists';
import { Events } from '../src/api/events';
import { ArtistDetailSkeleton } from '../src/components/skeletons/ArtistCardSkeleton';
import { normalizeRouteParam } from '../src/lib/routeParams';
import { Reviews } from '../src/api/reviews';
import { DirectoryProfileReviews } from '../src/components/reviews/DirectoryProfileReviews';
import { ArtistMerchStores } from '../src/components/merch/MerchStoreReputation';
import { useOptionalUserSettings } from '../src/providers/UserSettingsProvider';
import { formatEventMoment } from '../src/lib/time';
import { formatTicketMoney } from '../src/lib/tickets';
import { useToast } from '../src/hooks/useToast';
import { Toast } from '../src/components/Toast';

const WEB_URL = /^https?:\/\//i;
const HANDLE = /^@?([A-Za-z0-9._-]{1,60})$/;

// A stored link opens as is; a bare handle opens the profile on its network.
export const artistSocialUrl = (label: string, value: string): string | null => {
  const text = value.trim();
  if (WEB_URL.test(text)) return text;
  const handle = HANDLE.exec(text)?.[1];
  if (!handle) return null;
  if (label === 'Instagram') return `https://www.instagram.com/${handle}`;
  if (label === 'Twitter') return `https://x.com/${handle}`;
  return null;
};

export default function ArtistDetailScreen() {
  const { colors } = useAppTheme();
  const { artistId: rawArtistId } = useLocalSearchParams<{ artistId?: string | string[] }>();
  const router = useRouter();
  const { partyId } = useAuth();
  const qc = useQueryClient();
  const artistId = normalizeRouteParam(rawArtistId);
  const [refreshing, setRefreshing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const settings = useOptionalUserSettings();
  const english = settings?.locale?.startsWith('en') ?? false;
  const toast = useToast();
  const showToast = toast.show;

  const artistQuery = useQuery({
    queryKey: ['artist', artistId],
    queryFn: () => (artistId ? Artists.getById(artistId) : null),
    enabled: !!artistId
  });

  const eventsQuery = useQuery({
    queryKey: ['artist-events', artistId],
    queryFn: () => (artistId ? Events.list({ artistId }) : Promise.resolve([])),
    enabled: !!artistId
  });

  const artist = artistQuery.data;
  const directoryProfileQuery = useQuery({
    queryKey: ['directory-profile-by-party', artist?.partyId],
    queryFn: () => Reviews.getDirectoryProfileByParty(String(artist?.partyId)),
    enabled: artist?.partyId != null,
    retry: false,
  });
  const socialRows = useMemo(() => {
    if (!artist) return [];
    const links = artist.socialLinks || {};
    const rows = [
      { label: 'Instagram', value: artist.instagramHandle ?? links.instagram },
      { label: 'Spotify', value: artist.spotifyUrl ?? links.spotify },
      { label: 'Twitter', value: links.twitter },
      { label: 'YouTube', value: links.youtube },
      { label: 'SoundCloud', value: links.soundcloud }
    ];
    return rows.flatMap((row) => {
      const value = row.value ? `${row.value}`.trim() : '';
      return value ? [{ label: row.label, value, url: artistSocialUrl(row.label, value) }] : [];
    });
  }, [artist]);
  const upcomingEvents = useMemo(() => {
    if (!eventsQuery.data) return [];
    const now = new Date();
    return eventsQuery.data
      .filter(e => new Date(e.startTime) > now)
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
  }, [eventsQuery.data]);

  const handleEditProfile = useCallback(() => {
    router.push({ pathname: '/editArtistProfile', params: { artistId } });
  }, [artistId, router]);

  const followersQuery = useQuery<ArtistFollower[]>({
    queryKey: ['artist-followers', artistId],
    queryFn: () => (artistId ? Artists.listFollowers(artistId) : Promise.resolve([])),
    enabled: !!artistId
  });

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        artistQuery.refetch(),
        eventsQuery.refetch(),
        followersQuery.refetch(),
        artist.partyId != null ? directoryProfileQuery.refetch() : Promise.resolve(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const isFollowing = useMemo(() => {
    if (!followersQuery.data || !partyId) return false;
    return followersQuery.data.some((r) => String(r.followerPartyId) === String(partyId));
  }, [followersQuery.data, partyId]);

  const handleToggleFollow = useCallback(async () => {
    if (!artistId || followBusy) return;
    if (!partyId) {
      // Guests can tap Seguir: sign in and come back to this artist.
      router.push({
        pathname: '/auth',
        params: { returnTo: `/artistDetail?artistId=${encodeURIComponent(artistId)}` },
      });
      return;
    }
    setFollowBusy(true);
    try {
      if (isFollowing) {
        await Artists.unfollow(artistId, partyId);
      } else {
        await Artists.follow(artistId, partyId);
      }
      void qc.invalidateQueries({ queryKey: ['artist-followers', artistId] });
    } catch {
      showToast(isFollowing
        ? (english ? 'We couldn’t unfollow this artist. Please try again.' : 'No pudimos dejar de seguir a este artista. Inténtalo de nuevo.')
        : (english ? 'We couldn’t follow this artist. Please try again.' : 'No pudimos seguir a este artista. Inténtalo de nuevo.'));
    } finally {
      setFollowBusy(false);
    }
  }, [artistId, english, followBusy, partyId, isFollowing, qc, router, showToast]);

  const handleOpenSocial = useCallback((url: string) => {
    if (!WEB_URL.test(url)) return;
    void Linking.openURL(url).catch(() => showToast(english ? 'We couldn’t open the link.' : 'No pudimos abrir el enlace.'));
  }, [english, showToast]);

  // Only the artist's own account edits the profile; the server enforces it too.
  const canEditProfile = Boolean(partyId) && artist?.partyId != null && String(artist.partyId) === String(partyId);

  const handleEventPress = useCallback((eventId: string) => {
    router.push({ pathname: '/eventDetail', params: { eventId } });
  }, [router]);

  if (!artistId) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]}>
        <View style={styles.loadingContainer}>
          <Text style={[styles.error, { color: colors.danger }]}>{english ? 'Artist ID missing' : 'Falta el ID del artista'}</Text>
          <TouchableOpacity style={[styles.backButton, { backgroundColor: colors.actionPrimary }]} onPress={() => router.back()}>
            <Text style={[styles.backButtonText, { color: colors.actionPrimaryContrast }]}>{english ? 'Back' : 'Volver'}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (artistQuery.isLoading && !artist) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]}>
        <ArtistDetailSkeleton />
      </SafeAreaView>
    );
  }

  if (artistQuery.isError || !artist) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]}>
        <View style={styles.loadingContainer}>
          <Text style={[styles.error, { color: colors.danger }]}>{english ? 'The artist could not be loaded' : 'No se pudo cargar el artista'}</Text>
          <TouchableOpacity style={[styles.backButton, { backgroundColor: colors.actionPrimary }]} onPress={() => router.back()}>
            <Text style={[styles.backButtonText, { color: colors.actionPrimaryContrast }]}>{english ? 'Back' : 'Volver'}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.actionPrimary} colors={[colors.actionPrimary]} />
        }
      >
        <TouchableOpacity
          style={styles.backLink}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={english ? 'Back' : 'Volver'}
          hitSlop={8}
        >
          <Text style={[styles.backLinkText, { color: colors.actionPrimary }]}>← {english ? 'Back' : 'Volver'}</Text>
        </TouchableOpacity>

        {artist.imageUrl && (
          <Image source={{ uri: artist.imageUrl }} style={styles.artistImage} />
        )}

        <Text style={[styles.artistName, { color: colors.textPrimary }]}>{artist.name}</Text>

        {artist.bio && (
          <Text style={[styles.bio, { color: colors.textSecondary }]}>{artist.bio}</Text>
        )}

        {artist.genres && artist.genres.length > 0 && (
          <View style={styles.genresContainer}>
            {artist.genres.map((genre, idx) => (
              <View key={idx} style={[styles.genreTag, { backgroundColor: colors.infoSurface }]}>
                <Text style={[styles.genreText, { color: colors.actionPrimary }]}>{genre}</Text>
              </View>
            ))}
          </View>
        )}

        {socialRows.length > 0 && (
          <View style={styles.socialContainer}>
            {socialRows.map((row) => (row.url ? (
              <TouchableOpacity
                key={row.label}
                style={styles.socialButton}
                onPress={() => handleOpenSocial(row.url as string)}
                accessibilityRole="link"
                accessibilityLabel={english ? `Open ${artist.name} on ${row.label}` : `Abrir ${row.label} de ${artist.name}`}
              >
                <Text style={[styles.socialLink, styles.socialLinkActive, { color: colors.actionPrimary }]}>{row.label}</Text>
              </TouchableOpacity>
            ) : (
              <Text key={row.label} style={[styles.socialLink, { color: colors.textSecondary }]}>{row.label}: {row.value}</Text>
            )))}
          </View>
        )}

        <View style={{ flexDirection: 'row', gap: 12, marginBottom: 24 }}>
          {canEditProfile ? (
            <TouchableOpacity
              style={[styles.editButton, { backgroundColor: colors.actionPrimary }]}
              onPress={handleEditProfile}
              accessibilityRole="button"
            >
              <Text style={[styles.editButtonText, { color: colors.actionPrimaryContrast }]}>{english ? 'Edit profile' : 'Editar perfil'}</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={[
              styles.followButton,
              isFollowing ? { backgroundColor: colors.infoSurface } : { backgroundColor: colors.actionPrimary },
              followBusy && styles.followButtonBusy,
            ]}
            onPress={() => void handleToggleFollow()}
            disabled={followBusy}
            accessibilityRole="button"
            accessibilityState={{ disabled: followBusy, busy: followBusy, selected: isFollowing }}
            accessibilityHint={partyId ? undefined : (english ? 'We’ll ask you to sign in and bring you back to this artist' : 'Te pediremos iniciar sesión y volverás a este artista')}
          >
            <Text style={[styles.followButtonText, { color: isFollowing ? colors.textPrimary : colors.actionPrimaryContrast }]}>
              {isFollowing ? (english ? 'Following' : 'Siguiendo') : (english ? 'Follow' : 'Seguir')}
            </Text>
          </TouchableOpacity>
        </View>

        {upcomingEvents.length > 0 && (
          <View style={styles.eventsSection}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{english ? 'Upcoming events' : 'Próximos eventos'} ({upcomingEvents.length})</Text>
            {upcomingEvents.map(event => (
              <TouchableOpacity
                key={event.id}
                style={[styles.eventItem, { backgroundColor: colors.surface, borderLeftColor: colors.actionPrimary }]}
                onPress={() => handleEventPress(event.id)}
              >
                <View style={styles.eventHeader}>
                  <Text style={[styles.eventTitle, { color: colors.textPrimary }]}>{event.title}</Text>
                  {typeof event.ticketPrice === 'number' && (
                    <Text style={[styles.eventPrice, { color: colors.actionPrimary }]}>
                      {event.ticketPrice === 0
                        ? (english ? 'Free' : 'Gratis')
                        : formatTicketMoney(Math.round(event.ticketPrice * 100), event.currency ?? 'USD')}
                    </Text>
                  )}
                </View>
                <Text style={[styles.eventDateTime, { color: colors.textSecondary }]}>
                  {formatEventMoment(event.startTime, {
                    locale: settings?.locale,
                    eventTimeZone: event.timezone,
                    userTimeZone: settings?.timezone,
                  })}
                </Text>
                {event.venue && (
                  <Text style={[styles.eventVenue, { color: colors.textSecondary }]}>{event.venue.name}</Text>
                )}
              </TouchableOpacity>
            ))}
          </View>
        )}

        {upcomingEvents.length === 0 && !eventsQuery.isLoading && (
          <Text style={[styles.noEventsText, { color: colors.textSecondary }]}>{english ? 'No upcoming events' : 'No hay próximos eventos'}</Text>
        )}

        {artist.partyId != null ? <ArtistMerchStores artistPartyId={artist.partyId} /> : null}

        {directoryProfileQuery.data ? (
          <DirectoryProfileReviews
            profileId={directoryProfileQuery.data.id}
            slug={directoryProfileQuery.data.slug}
          />
        ) : null}
      </ScrollView>
      <Toast opacity={toast.opacity} message={toast.message} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, paddingVertical: 16, paddingBottom: 24 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  artistImage: { width: '100%', height: 240, borderRadius: 12, marginBottom: 16 },
  artistName: { fontSize: 24, fontWeight: '700', marginBottom: 8 },
  bio: { fontSize: 14, lineHeight: 20, marginBottom: 16 },
  genresContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  genreTag: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16 },
  genreText: { fontSize: 12, fontWeight: '600' },
  socialContainer: { marginBottom: 16 },
  socialLink: { fontSize: 13, marginBottom: 6 },
  socialButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: 12 },
  socialLinkActive: { fontSize: 15, fontWeight: '700', marginBottom: 0, textDecorationLine: 'underline' },
  backLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: 12, marginBottom: 4 },
  backLinkText: { fontSize: 15, fontWeight: '600' },
  followButtonBusy: { opacity: 0.6 },
  editButton: { paddingVertical: 12, borderRadius: 8, alignItems: 'center', marginBottom: 24 },
  editButtonText: { fontSize: 14, fontWeight: '700' },
  eventsSection: { marginTop: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  eventItem: { borderRadius: 8, padding: 12, marginBottom: 10, borderLeftWidth: 4 },
  eventHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 },
  eventTitle: { fontSize: 14, fontWeight: '600', flex: 1 },
  eventPrice: { fontSize: 13, fontWeight: '700', marginLeft: 8 },
  eventDateTime: { fontSize: 12, marginBottom: 4 },
  eventVenue: { fontSize: 12 },
  noEventsText: { fontSize: 14, textAlign: 'center', marginTop: 16 },
  error: { fontSize: 14, marginBottom: 12 },
  backButton: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
  backButtonText: { fontSize: 14, fontWeight: '700' },
  followButton: { minHeight: 44, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  followButtonText: { fontSize: 14, fontWeight: '700' }
});
