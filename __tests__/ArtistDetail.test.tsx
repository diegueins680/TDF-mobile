import React from 'react';
import { Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import ArtistDetailScreen, { artistSocialUrl } from '../app/artistDetail';

const mockFollow = jest.fn();
const mockInvalidateQueries = jest.fn();

jest.mock('@tanstack/react-query', () => ({
  useQuery: jest.fn(),
  useQueryClient: jest.fn(() => ({ invalidateQueries: mockInvalidateQueries })),
}));

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockPartyId: string | null = '42';
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ artistId: '7' }),
  useRouter: () => ({ push: mockPush, back: mockBack }),
}));

jest.mock('../src/providers/AuthProvider', () => ({
  useAuth: jest.fn(() => ({ partyId: mockPartyId })),
}));

jest.mock('../src/api/artists', () => ({
  Artists: {
    follow: (...args: unknown[]) => mockFollow(...args),
    unfollow: jest.fn(),
    listFollowers: jest.fn(),
  },
}));

describe('ArtistDetail screen', () => {
  const useQuery = jest.mocked(require('@tanstack/react-query').useQuery as jest.Mock);

  beforeEach(() => {
    jest.clearAllMocks();
    mockPartyId = '42';
    mockFollow.mockResolvedValue({});

    useQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      if (queryKey[0] === 'artist') {
        return {
          data: {
            id: '7',
            partyId: '7',
            name: 'Demo Artist',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
          isLoading: false,
          isError: false,
        };
      }

      if (queryKey[0] === 'artist-events') {
        return {
          data: [],
          isLoading: false,
          isError: false,
        };
      }

      if (queryKey[0] === 'artist-followers') {
        return {
          data: [],
          isLoading: false,
          isError: false,
        };
      }

      return {
        data: undefined,
        isLoading: false,
        isError: false,
      };
    });
  });

  it('uses the authenticated party id for follow actions', async () => {
    render(<ArtistDetailScreen />);

    fireEvent.press(screen.getByText('Seguir'));

    await waitFor(() => expect(mockFollow).toHaveBeenCalledWith('7', '42'));
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ['artist-followers', '7'] });
  });

  it('shows Editar perfil only to the account that owns the artist profile', () => {
    const view = render(<ArtistDetailScreen />);
    expect(screen.queryByText('Editar perfil')).toBeNull();
    view.unmount();

    mockPartyId = '7';
    render(<ArtistDetailScreen />);
    fireEvent.press(screen.getByText('Editar perfil'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/editArtistProfile', params: { artistId: '7' } });
  });

  it('lets a guest tap Seguir and sends them to sign in with a way back', () => {
    mockPartyId = null;
    render(<ArtistDetailScreen />);

    const follow = screen.getByRole('button', { name: 'Seguir' });
    expect(follow.props.accessibilityState).toMatchObject({ disabled: false });
    expect(screen.queryByText('Editar perfil')).toBeNull();
    fireEvent.press(follow);

    expect(mockPush).toHaveBeenCalledWith({ pathname: '/auth', params: { returnTo: '/artistDetail?artistId=7' } });
    expect(mockFollow).not.toHaveBeenCalled();
  });

  it('tells the person when following fails and ignores double taps while busy', async () => {
    let rejectFollow: (error: Error) => void = () => undefined;
    mockFollow.mockReturnValue(new Promise((_resolve, reject) => { rejectFollow = reject; }));
    render(<ArtistDetailScreen />);

    fireEvent.press(screen.getByText('Seguir'));
    fireEvent.press(screen.getByText('Seguir'));
    expect(mockFollow).toHaveBeenCalledTimes(1);

    await act(async () => { rejectFollow(new Error('boom')); });
    expect(await screen.findByText('No pudimos seguir a este artista. Inténtalo de nuevo.')).toBeTruthy();
    expect(screen.queryByText(/boom/)).toBeNull();
  });

  it('has a back control and opens social links instead of printing them', () => {
    const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    useQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => (queryKey[0] === 'artist' ? {
      data: {
        id: '7', partyId: '7', name: 'Demo Artist', instagramHandle: '@demo.artist',
        socialLinks: { spotify: 'https://open.spotify.com/artist/abc', youtube: 'javascript:alert(1)' },
        createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      },
      isLoading: false, isError: false,
    } : {
      data: queryKey[0] === 'artist-events' || queryKey[0] === 'artist-followers' ? [] : undefined,
      isLoading: false, isError: false,
    }));
    render(<ArtistDetailScreen />);

    fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
    expect(mockBack).toHaveBeenCalledTimes(1);

    fireEvent.press(screen.getByRole('link', { name: 'Abrir Instagram de Demo Artist' }));
    expect(openSpy).toHaveBeenCalledWith('https://www.instagram.com/demo.artist');
    fireEvent.press(screen.getByRole('link', { name: 'Abrir Spotify de Demo Artist' }));
    expect(openSpy).toHaveBeenCalledWith('https://open.spotify.com/artist/abc');
    // Anything that is not an http(s) link stays plain text and is never opened.
    expect(screen.queryByRole('link', { name: 'Abrir YouTube de Demo Artist' })).toBeNull();
    expect(artistSocialUrl('YouTube', 'javascript:alert(1)')).toBeNull();
    openSpy.mockRestore();
  });
});
