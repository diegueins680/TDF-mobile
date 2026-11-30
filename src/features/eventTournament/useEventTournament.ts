import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  EventTournamentAPI,
  tournamentAdminQueryKey,
  tournamentPublicQueryKey,
  type AdminTournament,
  type PublicTournament,
} from '../../api/eventTournament';
import { presentTournamentAlerts } from './localAlerts';
import {
  pairJourney,
  resolveFollowedPair,
  tournamentAlerts,
  type BracketView,
  type FollowedPair,
} from './tournamentModel';
import {
  claimNewAlertIds,
  loadAlertsEnabled,
  loadFollowedPair,
  loadTournamentSnapshot,
  saveAlertsEnabled,
  saveFollowedPair,
  saveTournamentSnapshot,
} from './tournamentStorage';

/** Faster while matches are being played; slow while people sign up. */
const LIVE_REFRESH_MS = 15_000;
const IDLE_REFRESH_MS = 60_000;

const isNotFound = (error: unknown): boolean =>
  typeof error === 'object' && error !== null
  && (error as { response?: { status?: number } }).response?.status === 404;

function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  return active;
}

export function useEventTournament(eventId: number | null, options: { authenticated: boolean }) {
  const qc = useQueryClient();
  const appActive = useAppActive();
  const [snapshot, setSnapshot] = useState<{ tournament: PublicTournament; savedAt: number } | null>(null);
  const [followed, setFollowedState] = useState<FollowedPair | null>(null);
  const [alertsEnabled, setAlertsEnabledState] = useState(false);
  const previous = useRef<BracketView | null>(null);

  useEffect(() => {
    if (!eventId) return;
    let live = true;
    void Promise.all([loadTournamentSnapshot(eventId), loadFollowedPair(eventId), loadAlertsEnabled(eventId)])
      .then(([stored, pair, alerts]) => {
        if (!live) return;
        setSnapshot(stored);
        setFollowedState(pair);
        setAlertsEnabledState(alerts);
        previous.current = stored?.tournament ?? null;
      });
    return () => {
      live = false;
    };
  }, [eventId]);

  const query = useQuery({
    queryKey: tournamentPublicQueryKey(eventId ?? 0),
    queryFn: () => EventTournamentAPI.getPublic(eventId as number),
    enabled: Boolean(eventId),
    // An API without the tournament routes answers 404: the event has none.
    retry: (count, error) => !isNotFound(error) && count < 2,
    refetchInterval: (state) => {
      if (!appActive) return false;
      const status = state.state.data?.status;
      if (!state.state.data) return state.state.error && !isNotFound(state.state.error) ? IDLE_REFRESH_MS : false;
      return status === 'drawn' ? LIVE_REFRESH_MS : status === 'finished' ? false : IDLE_REFRESH_MS;
    },
  });

  // Organizer access is decided by the API; a 401/403 simply means "not mine".
  const adminQuery = useQuery({
    queryKey: tournamentAdminQueryKey(eventId ?? 0),
    queryFn: () => EventTournamentAPI.getAdmin(eventId as number),
    enabled: Boolean(eventId && options.authenticated && query.data),
    retry: false,
    refetchInterval: appActive && query.data?.status === 'drawn' ? LIVE_REFRESH_MS : false,
  });

  const tournament: PublicTournament | null = query.data ?? (query.isError && !isNotFound(query.error) ? snapshot?.tournament ?? null : null);
  const fromSnapshot = !query.data && Boolean(tournament);
  const updatedAt = query.data ? query.dataUpdatedAt : snapshot?.savedAt ?? null;

  const followedPair = useMemo(
    () => (tournament ? resolveFollowedPair(tournament, followed) : null),
    [followed, tournament],
  );
  const journey = useMemo(
    () => (tournament && followed ? pairJourney(tournament, followedPair?.pairId ?? null) : null),
    [followed, followedPair, tournament],
  );

  // Save the reading, then announce what changed since the last one.
  useEffect(() => {
    if (!eventId || !query.data) return;
    const next = query.data;
    const before = previous.current;
    previous.current = next;
    void saveTournamentSnapshot(eventId, next);
    if (!alertsEnabled) return;
    const pairId = resolveFollowedPair(next, followed)?.pairId ?? null;
    const alerts = tournamentAlerts(before, next, pairId, next.title);
    if (alerts.length === 0) return;
    void claimNewAlertIds(eventId, alerts.map((alert) => alert.id)).then((fresh) => {
      const toShow = alerts.filter((alert) => fresh.includes(alert.id));
      if (toShow.length > 0) void presentTournamentAlerts(eventId, toShow);
    });
  }, [alertsEnabled, eventId, followed, query.data]);

  // Remember the resolved id, so a later rename of the pair does not lose it.
  useEffect(() => {
    if (!eventId || !followed || !followedPair || followed.pairId === followedPair.pairId) return;
    const next = { ...followed, pairId: followedPair.pairId, label: followedPair.label };
    setFollowedState(next);
    void saveFollowedPair(eventId, next);
  }, [eventId, followed, followedPair]);

  const follow = useCallback((pair: FollowedPair | null) => {
    if (!eventId) return;
    setFollowedState(pair);
    void saveFollowedPair(eventId, pair);
  }, [eventId]);

  const setAlertsEnabled = useCallback((enabled: boolean) => {
    if (!eventId) return;
    setAlertsEnabledState(enabled);
    void saveAlertsEnabled(eventId, enabled);
  }, [eventId]);

  const applyAdmin = useCallback((admin: AdminTournament) => {
    if (!eventId) return;
    qc.setQueryData(tournamentAdminQueryKey(eventId), admin);
    void qc.invalidateQueries({ queryKey: tournamentPublicQueryKey(eventId) });
  }, [eventId, qc]);

  return {
    tournament,
    hasTournament: Boolean(tournament),
    isLoading: query.isLoading,
    isRefreshing: query.isFetching,
    loadError: query.isError && !isNotFound(query.error) && !tournament,
    fromSnapshot,
    updatedAt,
    refresh: () => query.refetch(),
    followed,
    followedPair,
    journey,
    follow,
    alertsEnabled,
    setAlertsEnabled,
    admin: adminQuery.data ?? null,
    applyAdmin,
  };
}

export type EventTournamentState = ReturnType<typeof useEventTournament>;
