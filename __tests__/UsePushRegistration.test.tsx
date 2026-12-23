import { renderHook } from '@testing-library/react-native';
import { AppState, Platform } from 'react-native';

import { syncPushRegistration } from '../src/notifications/pushSubscriptions';
import { usePushRegistration } from '../src/notifications/usePushRegistration';

jest.mock('../src/providers/AuthProvider', () => ({
  useAuth: () => ({ token: 'Bearer synthetic-session', partyId: '42' }),
}));
jest.mock('../src/notifications/pushSubscriptions', () => ({
  syncPushRegistration: jest.fn(() => Promise.resolve('failed')),
}));
jest.mock('../src/navigation/nativeNotifications', () => ({
  loadNativeNotifications: jest.fn(() => Promise.resolve({ addPushTokenListener: () => ({ remove: jest.fn() }) })),
}));

const originalOS = Platform.OS;
afterAll(() => Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS }));

it('retries the registration when the app returns to the foreground, and stops after unmount', () => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
  const listeners: Array<(state: string) => void> = [];
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.push(listener as (state: string) => void);
    return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  const sync = jest.mocked(syncPushRegistration);
  const { unmount } = renderHook(() => usePushRegistration());
  expect(sync).toHaveBeenCalledTimes(1);
  listeners.forEach((listener) => listener('background'));
  expect(sync).toHaveBeenCalledTimes(1);
  listeners.forEach((listener) => listener('active'));
  expect(sync).toHaveBeenCalledTimes(2);
  expect(sync).toHaveBeenLastCalledWith({ partyId: '42', authorization: 'Bearer synthetic-session' });
  unmount();
  expect(remove).toHaveBeenCalled();
});
