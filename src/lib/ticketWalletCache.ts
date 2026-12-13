import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { EventTicket, EventTicketOrder } from '../types';

/**
 * Last successfully loaded ticket wallet, kept on the device so the QR codes
 * still open at the door without signal.
 *
 * Ticket codes are bearer credentials, so the payload lives in the platform
 * keystore (expo-secure-store), split in chunks to stay under its per-value
 * limit. Only a non-secret index (owner, chunk count, time) is in AsyncStorage.
 * The wallet belongs to one account and is removed on sign-out.
 *
 * Reopening the app without signal restores the stored session but cannot look
 * the account up, so the wallet is also bound to a digest of the session that
 * saved it: the same session may read it back before the account is known.
 * Saves and clears run one at a time, in the order they were requested, so a
 * save still writing when the person signs out cannot outlive the clear.
 */

export type TicketWalletEvent = {
  title: string;
  startTime?: string | null;
  timezone?: string | null;
  venueName?: string | null;
};

export type TicketWalletSnapshot = {
  savedAt: string;
  orders: EventTicketOrder[];
  heldTickets: EventTicket[];
  events: Record<string, TicketWalletEvent>;
};

type WalletIndex = { owner: string; chunks: number; savedAt: string };

const INDEX_KEY = 'tdf-ticket-wallet-index-v1';
const CHUNK_KEY_PREFIX = 'tdf.ticket-wallet.v1.';
const SESSION_KEY = 'tdf.ticket-wallet.v1.session';
const CHUNK_SIZE = 1800;
const MAX_CHUNKS = 40;
const USABLE_TICKET_STATUSES = ['issued', 'checked_in', 'checkedin'];

const secureOptions = (): SecureStore.SecureStoreOptions => ({
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
});

const isUsableTicket = (ticket: EventTicket): boolean =>
  USABLE_TICKET_STATUSES.includes(ticket.status.trim().toLowerCase());

const compactTicket = (ticket: EventTicket): EventTicket => ({
  id: ticket.id,
  eventId: ticket.eventId,
  tierId: ticket.tierId,
  orderId: ticket.orderId,
  code: ticket.code,
  status: ticket.status,
});

// Only what the wallet needs to draw a credential: no buyer name or email.
const compactOrder = (order: EventTicketOrder): EventTicketOrder => ({
  id: order.id,
  eventId: order.eventId,
  tierId: order.tierId,
  quantity: order.quantity,
  amountCents: order.amountCents,
  currency: order.currency,
  status: order.status,
  purchasedAt: order.purchasedAt ?? order.createdAt ?? null,
  tickets: order.tickets.filter(isUsableTicket).map(compactTicket),
});

const sessionDigest = async (sessionToken: string | null | undefined): Promise<string | null> => {
  const normalized = sessionToken?.trim();
  if (!normalized) return null;
  try {
    return await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `tdf-ticket-wallet:${normalized}`);
  } catch {
    return null;
  }
};

// Writes to the wallet run strictly in request order.
let writeQueue: Promise<unknown> = Promise.resolve();
const enqueueWrite = <T>(task: () => Promise<T>): Promise<T> => {
  const run = writeQueue.then(task, task);
  writeQueue = run.catch(() => undefined);
  return run;
};

const readIndex = async (): Promise<WalletIndex | null> => {
  try {
    const raw = await AsyncStorage.getItem(INDEX_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WalletIndex> | null;
    if (
      !parsed
      || typeof parsed.owner !== 'string'
      || typeof parsed.chunks !== 'number'
      || !Number.isInteger(parsed.chunks)
      || parsed.chunks < 0
      || parsed.chunks > MAX_CHUNKS
    ) return null;
    return { owner: parsed.owner, chunks: parsed.chunks, savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '' };
  } catch {
    return null;
  }
};

const deleteChunks = async (count: number, from = 0) => {
  for (let index = from; index < count; index += 1) {
    try {
      await SecureStore.deleteItemAsync(`${CHUNK_KEY_PREFIX}${index}`);
    } catch {
      // Best effort: a chunk that cannot be removed is unreadable without its index.
    }
  }
};

const clearStoredWallet = async (): Promise<void> => {
  let stored: string | null = null;
  try {
    stored = await AsyncStorage.getItem(INDEX_KEY);
  } catch {
    stored = null;
  }
  // Without an index nothing was ever stored, so storage is left alone.
  if (stored === null) return;
  const index = await readIndex();
  try {
    await AsyncStorage.removeItem(INDEX_KEY);
  } catch {
    // Continue: the chunks below are the sensitive part.
  }
  // An unreadable index still means chunks may exist: sweep the whole budget.
  await deleteChunks(index ? index.chunks : MAX_CHUNKS);
  try {
    await SecureStore.deleteItemAsync(SESSION_KEY);
  } catch {
    // Best effort: the binding is a digest and unlocks nothing without the index.
  }
};

/**
 * Removes the stored wallet. Called on sign-out; never throws. It waits for any
 * save already under way, so that save cannot publish the wallet afterwards.
 */
export async function clearTicketWallet(): Promise<void> {
  if (Platform.OS === 'web') return;
  await enqueueWrite(clearStoredWallet);
}

export function buildTicketWalletSnapshot(
  orders: readonly EventTicketOrder[],
  heldTickets: readonly EventTicket[],
  events: Record<string, TicketWalletEvent>,
  now = new Date(),
): TicketWalletSnapshot {
  const keptOrders = orders.map(compactOrder).filter((order) => order.tickets.length > 0);
  const keptHeld = heldTickets.filter(isUsableTicket).map(compactTicket);
  const eventIds = new Set([...keptOrders.map((order) => String(order.eventId)), ...keptHeld.map((ticket) => String(ticket.eventId))]);
  const keptEvents: Record<string, TicketWalletEvent> = {};
  eventIds.forEach((id) => {
    const event = events[id];
    if (!event?.title) return;
    keptEvents[id] = {
      title: event.title,
      startTime: event.startTime ?? null,
      timezone: event.timezone ?? null,
      venueName: event.venueName ?? null,
    };
  });
  return { savedAt: now.toISOString(), orders: keptOrders, heldTickets: keptHeld, events: keptEvents };
}

/**
 * Stores the wallet for `owner` (the signed-in party), bound to the session
 * that loaded it. Returns whether it was saved.
 */
export async function saveTicketWallet(
  owner: string | null | undefined,
  snapshot: TicketWalletSnapshot,
  sessionToken?: string | null,
): Promise<boolean> {
  const normalizedOwner = owner?.trim();
  if (Platform.OS === 'web' || !normalizedOwner) return false;
  return enqueueWrite(() => writeWallet(normalizedOwner, snapshot, sessionToken));
}

const writeWallet = async (
  normalizedOwner: string,
  snapshot: TicketWalletSnapshot,
  sessionToken: string | null | undefined,
): Promise<boolean> => {
  try {
    if (snapshot.orders.length === 0 && snapshot.heldTickets.length === 0) {
      await clearStoredWallet();
      return false;
    }
    // Drop the oldest purchases first if the wallet outgrows the keystore budget.
    const trimmed: TicketWalletSnapshot = { ...snapshot, orders: [...snapshot.orders] };
    let payload = JSON.stringify(trimmed);
    while (payload.length > CHUNK_SIZE * MAX_CHUNKS && trimmed.orders.length > 0) {
      trimmed.orders.pop();
      payload = JSON.stringify(trimmed);
    }
    if (payload.length > CHUNK_SIZE * MAX_CHUNKS) return false;

    const previous = await readIndex();
    const chunkCount = Math.ceil(payload.length / CHUNK_SIZE);
    // Invalidate the old index first so a partial write is never read back.
    await AsyncStorage.removeItem(INDEX_KEY);
    for (let index = 0; index < chunkCount; index += 1) {
      await SecureStore.setItemAsync(
        `${CHUNK_KEY_PREFIX}${index}`,
        payload.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE),
        secureOptions(),
      );
    }
    if (previous && previous.chunks > chunkCount) await deleteChunks(previous.chunks, chunkCount);
    const digest = await sessionDigest(sessionToken);
    if (digest) await SecureStore.setItemAsync(SESSION_KEY, digest, secureOptions());
    else await SecureStore.deleteItemAsync(SESSION_KEY);
    const nextIndex: WalletIndex = { owner: normalizedOwner, chunks: chunkCount, savedAt: trimmed.savedAt };
    await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(nextIndex));
    return true;
  } catch {
    return false;
  }
};

const isTicket = (value: unknown): value is EventTicket => {
  if (!value || typeof value !== 'object') return false;
  const ticket = value as Record<string, unknown>;
  return typeof ticket.id === 'string' && typeof ticket.code === 'string' && typeof ticket.status === 'string';
};

const isOrder = (value: unknown): value is EventTicketOrder => {
  if (!value || typeof value !== 'object') return false;
  const order = value as Record<string, unknown>;
  return typeof order.id === 'string'
    && typeof order.status === 'string'
    && typeof order.quantity === 'number'
    && typeof order.amountCents === 'number'
    && typeof order.currency === 'string'
    && Array.isArray(order.tickets)
    && order.tickets.every(isTicket);
};

const savedBySession = async (sessionToken: string | null | undefined): Promise<boolean> => {
  const digest = await sessionDigest(sessionToken);
  if (!digest) return false;
  const stored = await SecureStore.getItemAsync(SESSION_KEY, secureOptions());
  return typeof stored === 'string' && stored === digest;
};

/**
 * Reads the wallet stored for `owner`; another account's wallet is never
 * returned. While the account is still unknown (the app reopened without
 * signal), the wallet is returned only to the session that saved it.
 */
export async function loadTicketWallet(
  owner: string | null | undefined,
  sessionToken?: string | null,
): Promise<TicketWalletSnapshot | null> {
  const normalizedOwner = owner?.trim();
  if (Platform.OS === 'web') return null;
  if (!normalizedOwner && !sessionToken?.trim()) return null;
  try {
    // Let a save or clear already under way finish before reading.
    await writeQueue;
    const index = await readIndex();
    if (!index || index.chunks === 0) return null;
    if (normalizedOwner ? index.owner !== normalizedOwner : !(await savedBySession(sessionToken))) return null;
    let payload = '';
    for (let chunk = 0; chunk < index.chunks; chunk += 1) {
      const part = await SecureStore.getItemAsync(`${CHUNK_KEY_PREFIX}${chunk}`, secureOptions());
      if (typeof part !== 'string') return null;
      payload += part;
    }
    const parsed = JSON.parse(payload) as Partial<TicketWalletSnapshot> | null;
    if (!parsed || !Array.isArray(parsed.orders) || !Array.isArray(parsed.heldTickets)) return null;
    if (!parsed.orders.every(isOrder) || !parsed.heldTickets.every(isTicket)) return null;
    return {
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : index.savedAt,
      orders: parsed.orders,
      heldTickets: parsed.heldTickets,
      events: parsed.events && typeof parsed.events === 'object' ? parsed.events : {},
    };
  } catch {
    return null;
  }
}
