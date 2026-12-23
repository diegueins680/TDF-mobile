import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import {
  buildTicketWalletSnapshot,
  clearTicketWallet,
  loadTicketWallet,
  saveTicketWallet,
} from '../src/lib/ticketWalletCache';
import type { EventTicket, EventTicketOrder } from '../src/types';

const mockSecure = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'unlocked-this-device',
  getItemAsync: jest.fn(async (key: string) => mockSecure.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => { mockSecure.set(key, value); }),
  deleteItemAsync: jest.fn(async (key: string) => { mockSecure.delete(key); }),
}));

jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: jest.fn(async (_algorithm: string, value: string) => {
    const { createHash } = jest.requireActual<typeof import('crypto')>('crypto');
    return createHash('sha256').update(value).digest('hex');
  }),
}));

const ticket = (id: string, status = 'issued'): EventTicket => ({
  id, eventId: '7', tierId: '2', orderId: '1', code: `TDF-${id}`, status,
  holderName: 'Ana Pérez', holderEmail: 'ana@example.com',
});
const order = (id: string, tickets: EventTicket[]): EventTicketOrder => ({
  id, eventId: '7', tierId: '2', quantity: tickets.length, amountCents: 1500, currency: 'USD', status: 'paid',
  buyerName: 'Ana Pérez', buyerEmail: 'ana@example.com', purchasedAt: '2026-12-01T10:00:00Z', tickets,
});
const events = { '7': { title: 'PATCH CULTURE', startTime: '2026-12-13T01:00:00Z', timezone: 'America/Guayaquil', venueName: 'TDF' } };

describe('ticket wallet cache', () => {
  beforeEach(async () => {
    mockSecure.clear();
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  it('keeps only usable credentials and no buyer contact data', () => {
    const snapshot = buildTicketWalletSnapshot(
      [order('1', [ticket('a'), ticket('b', 'refunded')]), order('2', [ticket('c', 'cancelled')])],
      [ticket('d'), ticket('e', 'refunded')],
      { ...events, '99': { title: 'Otro' } },
    );
    expect(snapshot.orders).toHaveLength(1);
    expect(snapshot.orders[0].tickets.map((entry) => entry.code)).toEqual(['TDF-a']);
    expect(snapshot.heldTickets.map((entry) => entry.code)).toEqual(['TDF-d']);
    expect(Object.keys(snapshot.events)).toEqual(['7']);
    expect(JSON.stringify(snapshot)).not.toContain('ana@example.com');
    expect(JSON.stringify(snapshot)).not.toContain('Ana Pérez');
  });

  it('round-trips through the keystore in chunks, never through AsyncStorage', async () => {
    const tickets = Array.from({ length: 60 }, (_, index) => ticket(`code-${index}`));
    const snapshot = buildTicketWalletSnapshot([order('1', tickets)], [], events);
    await expect(saveTicketWallet('42', snapshot)).resolves.toBe(true);
    expect(mockSecure.size).toBeGreaterThan(1);
    const stored = await AsyncStorage.getItem('tdf-ticket-wallet-index-v1');
    expect(stored).not.toContain('TDF-code');
    const loaded = await loadTicketWallet('42');
    expect(loaded?.orders[0].tickets).toHaveLength(60);
    expect(loaded?.events['7'].title).toBe('PATCH CULTURE');
  });

  it('never returns one account wallet to another and forgets it on sign-out', async () => {
    await saveTicketWallet('42', buildTicketWalletSnapshot([order('1', [ticket('a')])], [], events));
    await expect(loadTicketWallet('43')).resolves.toBeNull();
    await expect(loadTicketWallet(null)).resolves.toBeNull();
    await clearTicketWallet();
    expect(mockSecure.size).toBe(0);
    await expect(loadTicketWallet('42')).resolves.toBeNull();
  });

  it('leaves the keystore untouched on sign-out when nothing was saved', async () => {
    await clearTicketWallet();
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
  });

  it('does not store an empty wallet or one without an owner', async () => {
    await expect(saveTicketWallet('42', buildTicketWalletSnapshot([], [], {}))).resolves.toBe(false);
    await expect(saveTicketWallet(null, buildTicketWalletSnapshot([order('1', [ticket('a')])], [], events))).resolves.toBe(false);
    expect(mockSecure.size).toBe(0);
  });

  it('returns nothing when a chunk is missing or corrupt', async () => {
    await saveTicketWallet('42', buildTicketWalletSnapshot([order('1', [ticket('a')])], [], events));
    mockSecure.set('tdf.ticket-wallet.v1.0', '{broken');
    await expect(loadTicketWallet('42')).resolves.toBeNull();
  });

  it('opens the saved wallet for the same session before the account is known', async () => {
    const snapshot = buildTicketWalletSnapshot([order('1', [ticket('a')])], [], events);
    await saveTicketWallet('42', snapshot, 'session-one');
    const offline = await loadTicketWallet(null, 'session-one');
    expect(offline?.orders[0].tickets[0].code).toBe('TDF-a');
    await expect(loadTicketWallet(null, 'session-two')).resolves.toBeNull();
    await expect(loadTicketWallet(null, null)).resolves.toBeNull();
    // A known account always decides: the session alone never overrides it.
    await expect(loadTicketWallet('43', 'session-one')).resolves.toBeNull();
    expect([...mockSecure.values()].join('')).not.toContain('session-one');
  });

  it('does not open by session a wallet saved without one', async () => {
    const snapshot = buildTicketWalletSnapshot([order('1', [ticket('a')])], [], events);
    await saveTicketWallet('42', snapshot, 'session-one');
    await saveTicketWallet('42', snapshot);
    await expect(loadTicketWallet(null, 'session-one')).resolves.toBeNull();
    await expect(loadTicketWallet('42')).resolves.not.toBeNull();
  });

  it('a save still writing when the person signs out leaves nothing behind', async () => {
    const snapshot = buildTicketWalletSnapshot([order('1', [ticket('a')])], [], events);
    await saveTicketWallet('42', snapshot, 'session-one');
    const tickets = Array.from({ length: 60 }, (_, index) => ticket(`code-${index}`));
    const pendingSave = saveTicketWallet('42', buildTicketWalletSnapshot([order('1', tickets)], [], events), 'session-one');
    const pendingClear = clearTicketWallet();
    await Promise.all([pendingSave, pendingClear]);
    expect(await AsyncStorage.getItem('tdf-ticket-wallet-index-v1')).toBeNull();
    expect(mockSecure.size).toBe(0);
    await expect(loadTicketWallet('42', 'session-one')).resolves.toBeNull();
  });
});
