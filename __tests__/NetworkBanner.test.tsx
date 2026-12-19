import React from 'react';
import { StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { NetworkBanner, NetworkProvider } from '../src/providers/NetworkProvider';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('../src/hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));

describe('NetworkBanner', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it('announces the loss of connection below the status bar', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;

    render(<NetworkProvider><NetworkBanner /></NetworkProvider>);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    const banner = screen.getByTestId('network-banner');
    expect(banner.props.accessibilityRole).toBe('alert');
    expect(banner.props.accessibilityLiveRegion).toBe('assertive');
    expect(StyleSheet.flatten(banner.props.style).paddingTop).toBeGreaterThanOrEqual(47);
    expect(screen.getByText('Sin conexión')).toBeTruthy();
  });
});
