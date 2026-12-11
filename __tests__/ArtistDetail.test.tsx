import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { Alert, Linking } from 'react-native';
import ArtistDetailScreen from '../app/artistDetail';

let mockLinkedPartyId: string | null;
let mockAcceptsTips: boolean;
const mockFollow = jest.fn();
const mockInvalidateQueries = jest.fn();

jest.mock('@tanstack/react-query', () => ({
  useQuery: jest.fn(),
  useQueryClient: jest.fn(() => ({ invalidateQueries: mockInvalidateQueries })),
}));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ artistId: '7' }),
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));

jest.mock('../src/providers/AuthProvider', () => ({
  useAuth: jest.fn(() => ({ partyId: '42' })),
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
    mockLinkedPartyId = '71';
    mockAcceptsTips = false;
    mockFollow.mockResolvedValue({});

    useQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      if (queryKey[0] === 'artist') {
        return {
          data: {
            id: '7',
            partyId: '71',
            linkedPartyId: mockLinkedPartyId,
            name: 'Demo Artist',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
          isLoading: false,
          isError: false,
        };
      }

      if (queryKey[0] === 'artist-tip-available') {
        return { data: mockAcceptsTips };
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

  it('opens the linked party’s public profile for an eligible artist', () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    mockAcceptsTips = true;
    render(<ArtistDetailScreen />);
    expect(useQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['artist-tip-available', '71'] }));
    fireEvent.press(screen.getByRole('link', { name: 'Dar propina' }));
    expect(open).toHaveBeenCalledWith('https://www.tdfrecords.net/artista/71#artist-tip-heading');
    open.mockRestore();
  });

  it('hides tipping when unavailable or when only a social-event ID is known', () => {
    const view = render(<ArtistDetailScreen />);
    expect(screen.queryByText('Dar propina')).toBeNull();
    mockLinkedPartyId = null;
    mockAcceptsTips = true;
    view.rerender(<ArtistDetailScreen />);
    expect(screen.queryByText('Dar propina')).toBeNull();
  });

  it('gives the fan feedback if the browser cannot open', async () => {
    mockAcceptsTips = true;
    const open = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('unavailable'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    render(<ArtistDetailScreen />);
    fireEvent.press(screen.getByText('Dar propina'));
    await waitFor(() => expect(alert).toHaveBeenCalledWith('No se pudo abrir el perfil', 'Vuelve a intentarlo.'));
    open.mockRestore();
    alert.mockRestore();
  });

  it('uses the authenticated party id for follow actions', async () => {
    render(<ArtistDetailScreen />);

    fireEvent.press(screen.getByText('Seguir'));

    await waitFor(() => expect(mockFollow).toHaveBeenCalledWith('7', '42'));
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ['artist-followers', '7'] });
  });
});
