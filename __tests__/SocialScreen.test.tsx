import React from 'react';
import { setAuthToken } from '../src/api/client';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { FlatList } from 'react-native';

const mockMutate = jest.fn();
const mockPush = jest.fn();
const mockInvalidateQueries = jest.fn();
const mockSetQueryData = jest.fn();
let mockFollows: Array<{ ffArtistId: number; ffArtistName: string }> = [];
const mockCapture = jest.fn();
type FirstValueCompletionArgs = [
  string | null | undefined,
  string,
  () => boolean,
  { capture: typeof mockCapture },
];
const mockRecordFirstValueCompletion = jest.fn<Promise<boolean>, FirstValueCompletionArgs>(async () => false);
const mockMutationOptions: Array<{
  mutationFn?: (variables: unknown) => Promise<unknown>;
  onSuccess?: (result: unknown, variables: unknown) => void;
}> = [];
const mockUseQuery = jest.fn(({ queryKey }: { queryKey: unknown[] }) => {
  if (queryKey[0] === 'social-mode') return { data: { mode: mockSocialMode }, isLoading: false, isError: false };
  if (queryKey[0] === 'social-following') {
    return {
      data: [{
        pfFollowerId: 42,
        pfFollowingId: 7,
        pfFollowerName: 'Demo Fan',
        pfFollowingName: 'Fan Uno',
        pfStartedAt: '2026-06-18',
        pfViaNfc: false,
      }],
      isLoading: false,
      isError: false,
    };
  }

  if (queryKey[0] === 'social-followers') {
    return {
      data: [{
        pfFollowerId: 9,
        pfFollowingId: 42,
        pfFollowerName: 'Fan Dos',
        pfFollowingName: 'Demo Fan',
        pfStartedAt: '2026-06-18',
        pfViaNfc: false,
      }],
      isLoading: false,
      isError: false,
    };
  }

  if (queryKey[0] === 'fan-artist-follows') return { data: mockFollows, isLoading: false, isError: false };

  if (queryKey[0] === 'onboarding') {
    return {
      data: [{ apArtistId: 71, apDisplayName: 'Artista Uno' }],
      isLoading: false,
      isError: false,
    };
  }

  return { data: [], isLoading: false, isError: false };
});

let mockSocialMode: 'legacy' | 'paused' = 'legacy';
let mockPeopleFound = [{
  partyId: 17,
  partyType: 'person',
  displayName: 'Ana María Ruiz',
  username: null,
  avatarUrl: null,
  secondaryLabel: null,
  accountStatus: 'active',
}];
const mockUseInfiniteQuery = jest.fn((_options: { queryKey: unknown[] }) => ({
  data: { pages: [{ items: mockPeopleFound, nextCursor: null }] },
  isFetching: false,
  isFetchingNextPage: false,
  isError: false,
  isFetchNextPageError: false,
  hasNextPage: false,
  fetchNextPage: jest.fn(),
  refetch: jest.fn(),
}));

jest.mock('../src/analytics/posthog', () => ({
  getAnalyticsClient: () => ({ ready: true, capture: jest.fn(), identify: jest.fn(), reset: jest.fn(), screen: jest.fn(), __raw: null }),
}));

jest.mock('@tanstack/react-query', () => ({
  useInfiniteQuery: (options: { queryKey: unknown[] }) => mockUseInfiniteQuery(options),
  useMutation: jest.fn((options) => {
    mockMutationOptions.push(options);
    return {
    mutate: mockMutate,
    isPending: false,
    error: null,
    };
  }),
  useQuery: (options: { queryKey: unknown[] }) => mockUseQuery(options),
  useQueryClient: jest.fn(() => ({ invalidateQueries: mockInvalidateQueries, setQueryData: mockSetQueryData })),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('../src/providers/AuthProvider', () => ({
  useAuth: jest.fn(() => ({
    token: 'Bearer demo',
    partyId: '42',
    session: { displayName: 'Demo Fan' },
    loading: false,
  })),
}));

jest.mock('../src/providers/UserSettingsProvider', () => {
  const useUserSettings = jest.fn(() => ({ partyId: '42', displayName: 'Demo Fan', locale: 'es' }));
  return { useUserSettings, useOptionalUserSettings: () => useUserSettings() };
});

jest.mock('../src/analytics/AnalyticsProvider', () => ({
  useAnalytics: () => ({ capture: mockCapture }),
}));

jest.mock('../src/lib/firstValueCompletion', () => ({
  recordFirstValueCompletion: (...args: FirstValueCompletionArgs) => mockRecordFirstValueCompletion(...args),
}));

jest.mock('../src/api/fanArtists', () => ({ FanArtists: { list: jest.fn(), listFollows: jest.fn(), follow: jest.fn() } }));

const SocialScreen = require('../app/(tabs)/social').default;

describe('Social screen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMutationOptions.length = 0;
    mockFollows = [];
    mockSocialMode = 'legacy';
    mockPeopleFound = [{ partyId: 17, partyType: 'person', displayName: 'Ana María Ruiz', username: null, avatarUrl: null, secondaryLabel: null, accountStatus: 'active' }];
    setAuthToken('Bearer demo');
    jest.requireMock('../src/providers/AuthProvider').useAuth.mockReturnValue({ token: 'Bearer demo', partyId: '42', session: { displayName: 'Demo Fan' }, loading: false });

    jest.requireMock('../src/providers/UserSettingsProvider').useUserSettings.mockReturnValue({ partyId: '42', displayName: 'Demo Fan', locale: 'es' });
  });

  it('shows the social tab in English when English is selected', () => {
    jest.requireMock('../src/providers/UserSettingsProvider').useUserSettings.mockReturnValue({ partyId: '42', displayName: 'Demo Fan', locale: 'en-US' });
    render(<SocialScreen />);

    expect(screen.getByRole('header', { name: 'Follow' })).toBeTruthy();
    expect(screen.getByText(/See who you follow and who follows you/)).toBeTruthy();
    expect(screen.getByText(/Following \(1\)/)).toBeTruthy();
    expect(screen.getByText(/Followers \(1\)/)).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Your network of people' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unfollow Fan Uno' })).toBeTruthy();
    expect(screen.queryByText(/Siguiendo \(1\)/)).toBeNull();
    expect(screen.queryByText('Dejar de seguir')).toBeNull();

    fireEvent.press(screen.getByRole('tab', { name: 'Followers, 1 connection' }));
    expect(screen.getByRole('button', { name: 'Follow Fan Dos' })).toBeTruthy();
  });

  it('keeps the visible social surface focused on following', () => {
    render(<SocialScreen />);

    expect(screen.getByRole('header', { name: 'Seguir' })).toBeTruthy();
    expect(screen.getByText(/Siguiendo \(1\)/i)).toBeTruthy();
    expect(screen.getByText(/Seguidores \(1\)/i)).toBeTruthy();
    expect(screen.getByText('Fan Uno')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Tu red de personas' })).toBeTruthy();
    expect(mockUseQuery).not.toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: ['parties'] }),
    );

    expect(screen.queryByText(/Agregar amigo/i)).toBeNull();
    expect(screen.queryByText(/Sugerencias/i)).toBeNull();
    expect(screen.queryByText(/Amigos/i)).toBeNull();
    expect(screen.queryByText(/ID de contacto/i)).toBeNull();
  });

  it('finds any account by name from the social tab and follows it', () => {
    render(<SocialScreen />);

    expect(screen.getByLabelText('Buscar personas').props.placeholder).toBe('Nombre');
    expect(mockUseInfiniteQuery.mock.calls[0]?.[0].queryKey).toContain('social_connection');
    // With the keyboard open, the first tap on a result has to reach it.
    expect(screen.UNSAFE_getByType(FlatList).props.keyboardShouldPersistTaps).toBe('handled');

    fireEvent.press(screen.getByRole('button', { name: 'Seleccionar Ana María Ruiz' }));
    fireEvent.press(screen.getByRole('button', { name: 'Seguir a Ana María Ruiz' }));
    expect(mockMutate).toHaveBeenCalledWith(
      { targetId: 17, ownerPartyId: '42' },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );

    const followed = mockMutate.mock.calls[0][1] as { onSuccess: () => void };
    act(() => followed.onSuccess());
    expect(screen.queryByRole('button', { name: 'Seguir a Ana María Ruiz' })).toBeNull();
    expect(screen.getByLabelText('Buscar personas')).toBeTruthy();
  });

  it('shows a found person who is already followed without a second follow action', () => {
    mockPeopleFound = [{ partyId: 7, partyType: 'person', displayName: 'Fan Uno', username: null, avatarUrl: null, secondaryLabel: null, accountStatus: 'active' }];
    render(<SocialScreen />);

    fireEvent.press(screen.getByRole('button', { name: 'Seleccionar Fan Uno' }));
    expect(screen.getByLabelText('Ya sigues a Fan Uno')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Seguir a Fan Uno' })).toBeNull();
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it('offers no people search while follows are paused', () => {
    mockSocialMode = 'paused';
    render(<SocialScreen />);

    expect(screen.getByRole('header', { name: 'Tu red de personas' })).toBeTruthy();
    expect(screen.queryByLabelText('Buscar personas')).toBeNull();
    expect(mockUseInfiniteQuery).not.toHaveBeenCalled();
  });

  it('binds the real artist follow action to the initiating Party', async () => {
    render(<SocialScreen />);

    expect(screen.getByRole('header', { name: 'Empieza siguiendo a un artista' })).toBeTruthy();
    expect(screen.getByText('Artista Uno')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Seguir a Artista Uno' }));
    const variables = {
      artist: expect.objectContaining({ apArtistId: 71, apDisplayName: 'Artista Uno' }),
      ownerPartyId: '42',
    };
    expect(mockMutate).toHaveBeenCalledWith(expect.objectContaining(variables));

    const artistFollowOptions = mockMutationOptions[1];
    await act(async () => {
      artistFollowOptions.onSuccess?.({ ffArtistId: 71, ffArtistName: 'Artista Uno' }, {
        artist: { apArtistId: 71, apDisplayName: 'Artista Uno' },
        ownerPartyId: '42', stillOwnsSession: () => true,
      });
    });
    await waitFor(() => expect(mockRecordFirstValueCompletion).toHaveBeenCalledWith(
      '42',
      'artist_followed',
      expect.any(Function),
      expect.objectContaining({ capture: mockCapture }),
    ));
    const stillOwnsParty = mockRecordFirstValueCompletion.mock.calls[0][2] as () => boolean;
    expect(stillOwnsParty()).toBe(true);

    fireEvent.press(screen.getByRole('button', { name: 'Ver próximos eventos' }));
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/events');
  });

  it('renders the server follow after reopening and scopes the query to the current account', () => {
    mockFollows = [{ ffArtistId: 71, ffArtistName: 'Artista Uno' }];
    render(<SocialScreen />);
    expect(screen.getByRole('button', { name: 'Siguiendo a Artista Uno' }).props.accessibilityState.disabled).toBe(true);
    expect(mockUseQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['fan-artist-follows', '42'] }));
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it('does not classify a person follow as an artist or onboarding conversion', async () => {
    render(<SocialScreen />);
    await act(async () => {
      mockMutationOptions[0].onSuccess?.({}, {
        targetId: 7, ownerPartyId: '42',
      });
    });
    expect(mockRecordFirstValueCompletion).not.toHaveBeenCalled();
    expect(mockCapture).not.toHaveBeenCalledWith('artist_followed', expect.anything());
  });

  it('uses the canonical artist Party ID and ignores a previous account response', async () => {
    const { FanArtists } = jest.requireMock('../src/api/fanArtists');
    render(<SocialScreen />);
    const options = mockMutationOptions[1];
    const artist = { apArtistId: 71, apDisplayName: 'Artista Uno' };
    await options.mutationFn?.({ artist, ownerPartyId: '42', stillOwnsSession: () => true });
    expect(FanArtists.follow).toHaveBeenCalledWith(71);
    await expect(options.mutationFn?.({ artist, ownerPartyId: '99', stillOwnsSession: () => true })).rejects.toThrow('sesión');
    options.onSuccess?.({ ffArtistId: 71, ffArtistName: 'Artista Uno' }, { artist, ownerPartyId: '99', stillOwnsSession: () => true });
    expect(mockSetQueryData).not.toHaveBeenCalled();
    expect(mockRecordFirstValueCompletion).not.toHaveBeenCalled();
  });

  it('rejects a pending follow after leaving and returning to the same account', async () => {
    const { useAuth } = jest.requireMock('../src/providers/AuthProvider');
    const view = render(<SocialScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Seguir a Artista Uno' }));
    const variables = mockMutate.mock.calls[0][0];
    const oldOptions = mockMutationOptions[1];
    useAuth.mockReturnValue({ token: 'Bearer other', partyId: '99', session: {}, loading: false });
    view.rerender(<SocialScreen />);
    useAuth.mockReturnValue({ token: 'Bearer renewed', partyId: '42', session: {}, loading: false });
    view.rerender(<SocialScreen />);
    const currentOptions = mockMutationOptions[mockMutationOptions.length - 2];
    await act(async () => {
      oldOptions.onSuccess?.({ ffArtistId: 71, ffArtistName: 'Artista Uno' }, variables);
      currentOptions.onSuccess?.({ ffArtistId: 71, ffArtistName: 'Artista Uno' }, variables);
    });
    expect(mockSetQueryData).not.toHaveBeenCalled();
    expect(mockRecordFirstValueCompletion).not.toHaveBeenCalled();
  });

  it('rejects dispatch and receipt after credentials are revoked before React rerenders', async () => {
    render(<SocialScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Seguir a Artista Uno' }));
    const variables = mockMutate.mock.calls[0][0];
    const options = mockMutationOptions[1];
    setAuthToken(null);
    await expect(options.mutationFn?.(variables)).rejects.toThrow('sesión');
    options.onSuccess?.({ ffArtistId: 71, ffArtistName: 'Artista Uno' }, variables);
    expect(mockSetQueryData).not.toHaveBeenCalled();
    expect(mockRecordFirstValueCompletion).not.toHaveBeenCalled();
  });

});
