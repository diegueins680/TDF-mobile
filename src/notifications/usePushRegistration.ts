import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { useAuth } from '../providers/AuthProvider';
import { loadNativeNotifications } from '../navigation/nativeNotifications';
import { syncPushRegistration } from './pushSubscriptions';

/**
 * Silently registers the signed-in party's Expo push token once a session is
 * known, again whenever the OS rotates the device token, and whenever the app
 * returns to the foreground, so a sync that failed offline or before the user
 * allowed notifications in device settings is retried. Never prompts:
 * the permission request lives in PushPermissionPrompt.
 */
export function usePushRegistration() {
  const { token, partyId } = useAuth();
  useEffect(() => {
    if (Platform.OS === 'web' || !token || !partyId) return;
    let active = true;
    let subscription: { remove(): void } | undefined;
    const sync = () => {
      if (active) void syncPushRegistration({ partyId, authorization: token });
    };
    sync();
    // The stored token/party comparison keeps these retries from re-registering.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    void loadNativeNotifications().then((Notifications) => {
      if (!active) return;
      // The listener receives the native token; re-deriving the Expo token
      // inside sync keeps the backend on the current one.
      subscription = Notifications.addPushTokenListener(sync);
    }).catch(() => { /* Unsupported runtime. */ });
    return () => {
      active = false;
      appState.remove();
      subscription?.remove();
    };
  }, [token, partyId]);
}
