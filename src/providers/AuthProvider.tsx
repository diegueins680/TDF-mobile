import { PropsWithChildren, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { clearTicketWallet } from '../lib/ticketWalletCache';
import axios from 'axios';
import { AppState, Platform } from 'react-native';

import { setAuthToken, getAuthToken, get, normalizeAuthToken } from '../api/client';
import { revokePushRegistration } from '../notifications/pushSubscriptions';

export type AuthSessionSnapshot = {
  partyId: string | null;
  username: string | null;
  displayName: string | null;
  roles: string[];
  modules: string[];
  featureFlags: string[];
};

type AuthContextValue = {
  sessionEpoch: number;
  token: string | null;
  partyId: string | null;
  session: AuthSessionSnapshot | null;
  roles: string[];
  modules: string[];
  featureFlags: string[];
  loading: boolean;
  logoutState: 'idle' | 'pending' | 'failed' | 'complete';
  setToken: (
    next: string | null,
    nextPartyId?: string | number | null,
    nextSession?: Partial<AuthSessionSnapshot> | null,
  ) => void;
  clearToken: () => void;
  clearTokenPersisted: () => Promise<boolean>;
  refreshSession: () => Promise<void>;
};

const SECURE_STORAGE_KEY = 'tdf-auth-token';
const LEGACY_STORAGE_KEY = 'tdf-auth-token';
const LOGOUT_INTENT_KEY = 'tdf-auth-logout-intent-v1';

// Keep writes ordered across provider remounts. The marker carries no identity.
let storedTokenQueue: Promise<unknown> = Promise.resolve();
let volatileLogoutBarrier = false;

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const normalizeToken = (value: string | null | undefined): string | null => {
  return normalizeAuthToken(value) ?? null;
};

type SessionSnapshot = {
  partyId?: string | number | null;
  id?: string | number | null;
  username?: string | null;
  displayName?: string | null;
  roles?: unknown;
  modules?: unknown;
  featureFlags?: unknown;
};

const normalizePartyId = (value: string | number | null | undefined): string | null => {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? String(value) : null;
  }

  if (typeof value !== 'string') return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  return /^[1-9]\d*$/.test(trimmed) ? trimmed : null;
};

const readPartyId = (value: SessionSnapshot | null | undefined): string | null => {
  return normalizePartyId(value?.partyId ?? value?.id ?? null);
};

const normalizeStringList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((entry) => {
    if (typeof entry !== 'string') return [];
    const normalized = entry.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) return [];
    seen.add(normalized);
    return [normalized];
  });
};

const normalizeOptionalText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const normalizeSessionSnapshot = (
  value: SessionSnapshot | Partial<AuthSessionSnapshot> | null | undefined,
  fallbackPartyId: string | null = null,
): AuthSessionSnapshot => ({
  partyId: readPartyId(value as SessionSnapshot) ?? fallbackPartyId,
  username: normalizeOptionalText(value?.username),
  displayName: normalizeOptionalText(value?.displayName),
  roles: normalizeStringList(value?.roles),
  modules: normalizeStringList(value?.modules),
  featureFlags: normalizeStringList(value?.featureFlags),
});

const readSecureToken = async (): Promise<string | null> => {
  if (Platform.OS === 'web') return null;

  try {
    return await SecureStore.getItemAsync(SECURE_STORAGE_KEY);
  } catch {
    return null;
  }
};

const persistSecureToken = async (next: string | null): Promise<boolean> => {
  try {
    if (next) {
      await SecureStore.setItemAsync(SECURE_STORAGE_KEY, next);
    } else {
      await SecureStore.deleteItemAsync(SECURE_STORAGE_KEY);
    }

    return true;
  } catch {
    return false;
  }
};

const readLegacyToken = async (): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem(LEGACY_STORAGE_KEY);
  } catch {
    return null;
  }
};

const clearLegacyToken = async () => {
  try {
    await AsyncStorage.removeItem(LEGACY_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
};

const writeLogoutIntent = async (): Promise<boolean> => {
  try {
    await AsyncStorage.setItem(LOGOUT_INTENT_KEY, 'blocked');
    return true;
  } catch {
    return false;
  }
};

const hasStoredLogoutIntent = async (): Promise<boolean> => {
  if (volatileLogoutBarrier) return true;
  try {
    return await AsyncStorage.getItem(LOGOUT_INTENT_KEY) !== null;
  } catch {
    // An unreadable marker cannot authorize restoring a stored account.
    return true;
  }
};

export function AuthProvider({ children }: PropsWithChildren) {
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [token, setTokenState] = useState<string | null>(normalizeToken(getAuthToken()));
  const [partyId, setPartyIdState] = useState<string | null>(null);
  const [session, setSessionState] = useState<AuthSessionSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  // This provider survives the query/account boundary that remounts screens.
  const [logoutState, setLogoutState] = useState<AuthContextValue['logoutState']>('idle');
  const isMountedRef = useRef(true);
  const profileLookupIdRef = useRef(0);
  const authVersionRef = useRef(0);
  const appliedTokenRef = useRef<string | null>(normalizeToken(getAuthToken()));

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      profileLookupIdRef.current += 1;
      authVersionRef.current += 1;
    };
  }, []);

  const syncTokenState = useCallback((next: string | null) => {
    setTokenState(next);
    setAuthToken(next);
  }, []);

  const applyAuthState = useCallback((next: string | null) => {
    syncTokenState(next);

    if (appliedTokenRef.current === next) return;

    appliedTokenRef.current = next;
    setPartyIdState(null);
    setSessionState(null);
    setSessionEpoch((current) => current + 1);
  }, [syncTokenState]);

  const persistStoredToken = useCallback((
    next: string | null,
    options?: { preserveLegacyOnFailure?: boolean }
  ): Promise<boolean> => {
    volatileLogoutBarrier = true;
    const queued = storedTokenQueue
      .catch(() => undefined)
      .then(async () => {
        const markerWritten = await writeLogoutIntent();
        if (Platform.OS === 'web') {
          let persisted = false;
          try {
            if (next) {
              await AsyncStorage.setItem(LEGACY_STORAGE_KEY, next);
              persisted = true;
            } else {
              persisted = await clearLegacyToken();
            }
          } catch {
            // Keep the in-memory auth state usable when browser storage is unavailable.
          }
          if (next === null) {
            const durable = markerWritten || persisted;
            volatileLogoutBarrier = !durable;
            return durable;
          }
          if (!persisted) return false;
        } else {
          const securePersisted = await persistSecureToken(next);
          let legacyCleared = false;
          if (!options?.preserveLegacyOnFailure || securePersisted || next === null) {
            legacyCleared = await clearLegacyToken();
          }
          if (next === null) {
            const durable = markerWritten || (securePersisted && legacyCleared);
            volatileLogoutBarrier = !durable;
            return durable;
          }
          if (!securePersisted || !legacyCleared) return false;
        }
        try {
          await AsyncStorage.removeItem(LOGOUT_INTENT_KEY);
          volatileLogoutBarrier = false;
          return true;
        } catch {
          return false;
        }
      });

    storedTokenQueue = queued;
    return queued;
  }, []);

  const refreshPartyId = useCallback(async (
    forToken: string | null,
    fallbackPartyId?: string | null
  ) => {
    const lookupId = ++profileLookupIdRef.current;

    if (!forToken) {
      if (isMountedRef.current && lookupId === profileLookupIdRef.current) {
        setPartyIdState(null);
      }
      return;
    }

    try {
      const sessionValue = await get<SessionSnapshot | null>('/session');
      if (isMountedRef.current && lookupId === profileLookupIdRef.current) {
        if (sessionValue === null) {
          authVersionRef.current += 1;
          applyAuthState(null);
          await persistStoredToken(null);
          return;
        }
        const normalizedSession = normalizeSessionSnapshot(sessionValue, fallbackPartyId ?? null);
        setPartyIdState(normalizedSession.partyId);
        setSessionState(normalizedSession);
      }
    } catch (error) {
      if (isMountedRef.current && lookupId === profileLookupIdRef.current) {
        if (axios.isAxiosError(error) && error.response?.status === 401) {
          authVersionRef.current += 1;
          applyAuthState(null);
          await persistStoredToken(null);
          return;
        }
        setPartyIdState(fallbackPartyId ?? null);
        setSessionState((current) => current ?? normalizeSessionSnapshot(null, fallbackPartyId ?? null));
      }
    }
  }, [applyAuthState, persistStoredToken]);

  const refreshSession = useCallback(async () => {
    await refreshPartyId(token, partyId);
  }, [partyId, refreshPartyId, token]);

  useEffect(() => {
    if (!token) return;
    let lastRefreshAt = 0;
    const refreshIfNeeded = () => {
      const now = Date.now();
      if (now - lastRefreshAt < 60_000) return;
      lastRefreshAt = now;
      void refreshPartyId(token, partyId);
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshIfNeeded();
    });
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') refreshIfNeeded();
    }, 5 * 60_000);
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [partyId, refreshPartyId, token]);

  useEffect(() => {
    let cancelled = false;
    const bootstrapVersion = authVersionRef.current;
    const isStaleBootstrap = () =>
      cancelled || !isMountedRef.current || bootstrapVersion !== authVersionRef.current;

    (async () => {
      try {
        await storedTokenQueue;
        if (isStaleBootstrap()) return;
        const secureStored = await readSecureToken();
        const legacyStored = await readLegacyToken();
        const logoutBlocked = await hasStoredLogoutIntent();
        if (isStaleBootstrap()) return;
        if (logoutBlocked) {
          applyAuthState(null);
          await refreshPartyId(null);
          return;
        }
        const secureToken = normalizeToken(secureStored);
        const legacyToken = normalizeToken(legacyStored);
        const inMemoryToken = volatileLogoutBarrier ? null : normalizeToken(getAuthToken());
        const bootstrapToken = secureToken ?? legacyToken ?? inMemoryToken;

        if (isStaleBootstrap()) return;

        if (!bootstrapToken) {
          if (secureStored || legacyStored) {
            await persistStoredToken(null);
            if (isStaleBootstrap()) return;
          }

          applyAuthState(null);
          await refreshPartyId(null);
          return;
        }

        if (
          secureStored !== bootstrapToken ||
          legacyStored !== null ||
          (secureStored === null && legacyStored === null)
        ) {
          await persistStoredToken(bootstrapToken, {
            preserveLegacyOnFailure: Boolean(legacyToken) && !secureToken
          });
          if (isStaleBootstrap()) return;
        }

        applyAuthState(bootstrapToken);
        await refreshPartyId(bootstrapToken);
      } catch {
        if (isStaleBootstrap()) return;

        const inMemoryToken = volatileLogoutBarrier ? null : normalizeToken(getAuthToken());
        applyAuthState(inMemoryToken);
        await refreshPartyId(inMemoryToken);
      } finally {
        if (!cancelled && isMountedRef.current) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applyAuthState, persistStoredToken, refreshPartyId]);

  const updateToken = useCallback((
    next: string | null,
    nextPartyId?: string | number | null,
    nextSession?: Partial<AuthSessionSnapshot> | null,
  ) => {
    authVersionRef.current += 1;
    setSessionEpoch((current) => current + 1);
    profileLookupIdRef.current += 1;
    const normalized = normalizeToken(next);
    const normalizedPartyId = normalized ? normalizePartyId(nextPartyId) : null;
    setLoading(false);
    applyAuthState(normalized);

    if (normalized === null || normalizedPartyId !== null) {
      setPartyIdState(normalizedPartyId);
    }
    if (normalized && nextSession) {
      setSessionState(normalizeSessionSnapshot(nextSession, normalizedPartyId));
    }

    const persistence = persistStoredToken(normalized);
    // Offline ticket codes belong to the account that just signed out.
    if (normalized === null) void clearTicketWallet();

    if (normalized && normalizedPartyId === null) {
      void refreshPartyId(normalized);
    }
    return persistence;
  }, [applyAuthState, persistStoredToken, refreshPartyId]);

  const setToken = useCallback<AuthContextValue['setToken']>((next, nextPartyId, nextSession) => {
    setLogoutState('idle');
    void updateToken(next, nextPartyId, nextSession);
  }, [updateToken]);
  // Logout revokes this device's push token with the still-valid session first.
  // The revoke is bounded and never throws, so logout always proceeds.
  const clearToken = useCallback(() => {
    const current = appliedTokenRef.current;
    // The request is started with the captured credential before clearing.
    if (current) void revokePushRegistration(current).catch(() => undefined);
    setToken(null);
  }, [setToken]);
  const clearTokenPersisted = useCallback(async () => {
    setLogoutState('pending');
    // The revoke carries the captured credential, so clearing can start at once
    // and a login made while it runs is never replaced by this logout.
    const current = appliedTokenRef.current;
    const revoke = current ? revokePushRegistration(current).catch(() => undefined) : Promise.resolve();
    const persistence = updateToken(null);
    const logoutVersion = authVersionRef.current;
    try {
      const durable = await persistence;
      await revoke;
      if (isMountedRef.current && authVersionRef.current === logoutVersion) {
        setLogoutState(durable ? 'complete' : 'failed');
      }
      return durable;
    } catch (error) {
      if (isMountedRef.current && authVersionRef.current === logoutVersion) setLogoutState('failed');
      throw error;
    }
  }, [updateToken]);

  const value = useMemo<AuthContextValue>(
    () => ({
      sessionEpoch,
      token,
      partyId,
      session,
      roles: session?.roles ?? [],
      modules: session?.modules ?? [],
      featureFlags: session?.featureFlags ?? [],
      loading,
      logoutState,
      setToken,
      clearToken,
      clearTokenPersisted,
      refreshSession,
    }),
    [sessionEpoch, token, partyId, session, loading, logoutState, setToken, clearToken, clearTokenPersisted, refreshSession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function useOptionalAuth(): AuthContextValue | undefined {
  return useContext(AuthContext);
}
