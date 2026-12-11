import AsyncStorage from '@react-native-async-storage/async-storage';

import type { PublicTournament } from '../../api/eventTournament';
import type { FollowedPair } from './tournamentModel';

/**
 * What this device remembers about an event's tournament. Nothing here is an
 * account record: the followed pair and the alert switch live on the phone, so
 * following needs no sign-in.
 */
const key = (eventId: number, name: string) => `tdf-mobile/event-tournament/${eventId}/${name}`;

const readJson = async <T>(storageKey: string): Promise<T | null> => {
  try {
    const raw = await AsyncStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const writeJson = async (storageKey: string, value: unknown): Promise<void> => {
  try {
    await AsyncStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    // Storage is a convenience; the screen keeps working from memory.
  }
};

export const loadFollowedPair = async (eventId: number): Promise<FollowedPair | null> => {
  const stored = await readJson<FollowedPair>(key(eventId, 'followed-pair'));
  return stored && typeof stored.label === 'string' && stored.label.trim() ? stored : null;
};

export const saveFollowedPair = async (eventId: number, pair: FollowedPair | null): Promise<void> => {
  if (!pair) {
    try {
      await AsyncStorage.removeItem(key(eventId, 'followed-pair'));
    } catch {
      // See writeJson.
    }
    return;
  }
  await writeJson(key(eventId, 'followed-pair'), pair);
};

export type TournamentSnapshot = { tournament: PublicTournament; savedAt: number };

/** The last bracket this device read, shown when there is no signal. */
export const loadTournamentSnapshot = (eventId: number) =>
  readJson<TournamentSnapshot>(key(eventId, 'snapshot'));

export const saveTournamentSnapshot = (eventId: number, tournament: PublicTournament) =>
  writeJson(key(eventId, 'snapshot'), { tournament, savedAt: Date.now() } satisfies TournamentSnapshot);

export const loadAlertsEnabled = async (eventId: number): Promise<boolean> =>
  (await readJson<boolean>(key(eventId, 'alerts-enabled'))) === true;

export const saveAlertsEnabled = (eventId: number, enabled: boolean) =>
  writeJson(key(eventId, 'alerts-enabled'), enabled);

export const loadRemindersEnabled = async (eventId: number): Promise<boolean> =>
  (await readJson<boolean>(key(eventId, 'reminders-enabled'))) === true;

export const saveRemindersEnabled = (eventId: number, enabled: boolean) =>
  writeJson(key(eventId, 'reminders-enabled'), enabled);

const MAX_REMEMBERED_ALERTS = 200;

/** Returns the ids not shown before, and remembers them. */
export const claimNewAlertIds = async (eventId: number, ids: readonly string[]): Promise<string[]> => {
  if (ids.length === 0) return [];
  const storageKey = key(eventId, 'shown-alerts');
  const shown = (await readJson<string[]>(storageKey)) ?? [];
  const known = new Set(shown);
  const fresh = ids.filter((id) => !known.has(id));
  if (fresh.length > 0) {
    await writeJson(storageKey, [...shown, ...fresh].slice(-MAX_REMEMBERED_ALERTS));
  }
  return fresh;
};
