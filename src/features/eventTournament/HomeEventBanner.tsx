import { useMemo } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';

import { EventTournamentAPI, tournamentPublicQueryKey } from '../../api/eventTournament';
import { fiestaPalette, SUITS } from './eventProgram';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CANDIDATES = 6;

const daysUntil = (iso: string | null | undefined, now: number): string => {
  const start = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(start)) return '';
  const days = Math.floor((start - now) / (24 * 60 * 60 * 1000));
  if (start <= now) return 'Hoy';
  if (days <= 0) return 'Hoy';
  if (days === 1) return 'Mañana';
  return `En ${days} días`;
};

const hourWindow = () => {
  // A stable window per hour keeps the query key steady between renders.
  const hour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  return { from: new Date(hour).toISOString(), to: new Date(hour + WEEK_MS).toISOString(), hour };
};

/**
 * During an event's week, a public event that holds a tournament gets a
 * banner on the home screen. Any event qualifies; nothing is hard-coded.
 */
export function HomeEventBanner() {
  const router = useRouter();
  const window = useMemo(hourWindow, []);
  const events = useQuery({
    queryKey: ['home-event-banner', window.hour],
    queryFn: () => EventTournamentAPI.upcomingPublicEvents(window.from, window.to),
    staleTime: 10 * 60 * 1000,
  });
  const candidates = useMemo(
    () => (events.data ?? [])
      .filter((item) => /^\d+$/.test(item.id))
      .sort((left, right) => Date.parse(left.effectiveAt ?? '') - Date.parse(right.effectiveAt ?? ''))
      .slice(0, MAX_CANDIDATES),
    [events.data],
  );
  const tournaments = useQueries({
    queries: candidates.map((item) => ({
      queryKey: tournamentPublicQueryKey(Number(item.id)),
      queryFn: () => EventTournamentAPI.getPublic(Number(item.id)),
      staleTime: 60_000,
      retry: false,
    })),
  });
  const index = tournaments.findIndex((result) => result.data && result.data.status !== 'finished');
  if (index < 0) return null;
  const item = candidates[index];
  const tournament = tournaments[index].data!;
  const palette = fiestaPalette(item.title, item.summary);
  const live = tournament.status === 'drawn';

  return (
    <Pressable
      testID="homeEventBanner"
      onPress={() => router.push(`/eventos/${item.id}?torneo=1` as Href)}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}. ${tournament.title}. ${live ? 'En juego' : 'Ver el evento'}`}
      style={[styles.banner, { backgroundColor: palette.primary }]}
    >
      {item.imageUrl ? <Image source={{ uri: item.imageUrl }} style={styles.poster} accessibilityIgnoresInvertColors /> : null}
      <View style={styles.copy}>
        <Text style={[styles.when, { color: palette.gold }]}>{live ? '🔴 En vivo' : daysUntil(item.effectiveAt, Date.now())}</Text>
        <Text numberOfLines={2} style={[styles.title, { color: palette.primaryContrast }]}>{item.title}</Text>
        <Text numberOfLines={1} style={[styles.subtitle, { color: palette.primaryContrast }]}>
          {SUITS[0]} {tournament.title}{tournament.registrationOpen ? ' · inscripciones abiertas' : live ? ' · sigue la llave' : ''}
        </Text>
        <View style={[styles.cta, { backgroundColor: palette.gold }]}>
          <Text style={[styles.ctaText, { color: palette.ink }]}>{live ? 'Ver la llave' : 'Entrar al evento'} →</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: 22, overflow: 'hidden', flexDirection: 'row', minHeight: 150, marginBottom: 14 },
  poster: { width: 110, height: '100%' },
  copy: { flex: 1, padding: 14, gap: 4, justifyContent: 'center' },
  when: { fontSize: 15, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.5 },
  title: { fontSize: 22, fontWeight: '900' },
  subtitle: { fontSize: 15, fontWeight: '700', opacity: 0.95 },
  cta: { alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginTop: 6 },
  ctaText: { fontSize: 16, fontWeight: '900' },
});
