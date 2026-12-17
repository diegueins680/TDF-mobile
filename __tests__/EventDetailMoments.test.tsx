import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import EventDetailScreen from '../app/eventDetail';

const mockMutate = jest.fn();
const mockInvalidateQueries = jest.fn();
const mockCapture = jest.fn();
const mockSetQueryData = jest.fn();
const mockPush = jest.fn();
const mockRoute = { eventId: '42', utm_campaign: 'event_rsvp', utm_source: 'tdf_web' };
let mockPrevious: { status: string; showOnProfile: boolean } | null | undefined;
let mockPublic: boolean;
type FirstValueCompletionArgs = [
  string | null | undefined,
  string,
  () => boolean,
  { capture: typeof mockCapture },
];
const mockRecordFirstValueCompletion = jest.fn<Promise<boolean>, FirstValueCompletionArgs>(async () => false);
const mockRecordMomentReactionFirstValue = jest.fn<
  Promise<boolean>,
  [unknown, string | null, () => boolean, { capture: typeof mockCapture }]
>(async () => false);
const mockMutationOptions: Array<{
  mutationFn?: (variables: unknown) => Promise<unknown>;
  onMutate?: (variables: unknown) => Promise<string | undefined>;
  onSuccess?: (result: unknown, variables: unknown, nonce?: string) => void;
  onSettled?: () => void;
}> = [];

function publicationScope() {
  const client = require('../src/api/client');
  const version = client.getAuthSessionVersion();
  return { eventId: '42', actor: { actorKey: 'party:7', partyId: '7', displayName: 'Cuco' },
    preferRemote: true, queryKey: ['event-moments', '42', 'party:7', 'remote'],
    stillOwns: () => client.getAuthSessionVersion() === version };
}

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: 'MaterialCommunityIcons',
}));

jest.mock('@tanstack/react-query', () => ({
  useQuery: jest.fn(),
  useMutation: jest.fn((options) => {
    mockMutationOptions.push(options);
    return { mutate: mockMutate, isPending: false };
  }),
  useQueryClient: jest.fn(() => ({ invalidateQueries: mockInvalidateQueries, cancelQueries: jest.fn(), setQueryData: mockSetQueryData })),
}));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockRoute,
  useRouter: () => ({ back: jest.fn(), push: mockPush }),
}));

jest.mock('expo-image-picker', () => ({
  MediaTypeOptions: { Images: 'Images', All: 'All' },
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock('@stripe/stripe-react-native', () => ({
  Constants: { API_VERSIONS: { CORE: '2026-04-22.dahlia' } },
  initStripe: jest.fn(),
  usePaymentSheet: () => ({
    initPaymentSheet: jest.fn(async () => ({})),
    presentPaymentSheet: jest.fn(async () => ({})),
  }),
}));

jest.mock('../src/providers/AuthProvider', () => ({
  useAuth: () => ({ token: 'Bearer test-token', partyId: '7', session: { displayName: 'Cuco' } }),
}));

jest.mock('../src/providers/UserSettingsProvider', () => ({
  useUserSettings: () => ({
    partyId: '7',
    displayName: 'Cuco',
    locale: 'es',
    timezone: 'UTC',
    currency: 'USD',
    showEventRsvpsOnProfile: true,
    getCatalogItems: (code: string) => code === 'reaction-types' ? [{
      id: '50800000-0000-4000-8000-000000000001',
      code: 'fire',
      name: 'Fuego',
      nameEs: 'Fuego',
      nameEn: 'Fire',
      displaySymbol: '🔥',
    }] : [],
  }),
}));

jest.mock('../src/api/events', () => ({
  Events: {
    getById: jest.fn(),
    createMoment: jest.fn(),
    uploadMomentMedia: jest.fn(),
    getPublicById: jest.fn(),
    getMyRSVP: jest.fn(),
    getRSVPSummary: jest.fn(),
    getRSVPs: jest.fn(),
    getInvitations: jest.fn(),
    listTicketTiers: jest.fn(),
    listTicketOrders: jest.fn(),
    createTicketPaymentSheet: jest.fn(),
    updateTicketOrderStatus: jest.fn(),
    rsvp: jest.fn(),
    deleteRSVP: jest.fn(),
    sendInvitation: jest.fn(),
    respondToInvitation: jest.fn(),
  },
}));

jest.mock('../src/api/social', () => ({
  Social: {
    addFriend: jest.fn(),
  },
}));

jest.mock('../src/api/upload', () => ({
  uploadMedia: jest.fn(),
}));

jest.mock('../src/lib/liveBroadcastPublishing', () => ({
  RTCView: 'RTCView',
  startWhipBroadcastPublisher: jest.fn(),
}));

jest.mock('../src/analytics/AnalyticsProvider', () => ({
  useAnalytics: () => ({ capture: mockCapture }),
}));

jest.mock('../src/lib/momentReactionFirstValue', () => ({
  recordMomentReactionFirstValue: (...args: Parameters<typeof mockRecordMomentReactionFirstValue>) =>
    mockRecordMomentReactionFirstValue(...args),
}));

jest.mock('../src/lib/firstValueCompletion', () => ({
  recordFirstValueCompletion: (...args: FirstValueCompletionArgs) => mockRecordFirstValueCompletion(...args),
}));

describe('EventDetail moments tab', () => {
  const useQuery = jest.mocked(require('@tanstack/react-query').useQuery as jest.Mock);
  const imagePicker = jest.mocked(require('expo-image-picker'));

  beforeEach(() => {
    jest.clearAllMocks();
    mockMutationOptions.length = 0;
    mockPrevious = { status: 'INTERESTED', showOnProfile: false };
    mockPublic = true;

    useQuery.mockImplementation(({ queryKey }: { queryKey: unknown[] }) => {
      if (queryKey[0] === 'event') {
        return {
          data: {
            id: '42',
            title: 'TDF Showcase',
            startTime: '2026-04-10T20:00:00.000Z',
            endTime: '2026-04-11T01:00:00.000Z',
            venueId: '3',
            venue: {
              id: '3',
              name: 'Main Hall',
              address: 'Av. Siempre Viva',
              city: 'Quito',
              latitude: 0,
              longitude: 0,
              createdAt: '2026-04-01T00:00:00.000Z',
              updatedAt: '2026-04-01T00:00:00.000Z',
            },
            artistIds: ['99'],
            artists: [
              {
                id: '99',
                lineupProfileId: '99',
                partyId: '55',
                name: 'Demo Artist',
                genres: ['rock'],
                createdAt: '2026-04-01T00:00:00.000Z',
                updatedAt: '2026-04-01T00:00:00.000Z',
              },
            ],
            createdBy: '7',
            isPublic: true,
            publicListable: mockPublic,
            rsvpEligible: true,
            rsvpCount: 2,
            createdAt: '2026-04-01T00:00:00.000Z',
            updatedAt: '2026-04-01T00:00:00.000Z',
          },
          isLoading: false,
          isError: false,
        };
      }

      if (queryKey[0] === 'verified-lineup') {
        return { data: ['55'], isSuccess: true };
      }
      if (queryKey[0] === 'event-rsvps') {
        return { data: mockPrevious, isSuccess: mockPrevious !== undefined, isLoading: false };
      }

      if (queryKey[0] === 'event-rsvp-summary') {
        return { data: { goingCount: 2, interestedCount: 1 }, isLoading: false };
      }

      if (queryKey[0] === 'event-invitations') {
        return { data: [], isLoading: false };
      }

      if (queryKey[0] === 'saved-event-ids') {
        return { data: { ids: [], source: 'server', pendingCount: 0 }, isLoading: false };
      }

      if (queryKey[0] === 'event-ticket-tiers') {
        return { data: [], isLoading: false };
      }

      if (queryKey[0] === 'event-ticket-orders') {
        return { data: [], isLoading: false };
      }

      if (queryKey[0] === 'event-moments') {
        return {
          data: [
            {
              id: 'moment-1',
              eventId: '42',
              authorName: 'Andrea',
              authorPartyId: '12',
              caption: 'Luces arriba',
              media: {
                kind: 'image',
                uri: 'https://example.com/moment.jpg',
                mimeType: 'image/jpeg',
              },
              createdAt: '2026-04-10T22:00:00.000Z',
              reactions: {
                '50800000-0000-4000-8000-000000000001': ['party:7'],
              },
              comments: [],
            },
          ],
          isLoading: false,
        };
      }

      if (queryKey[0] === 'event-live-broadcasts') {
        return {
          data: [
            {
              id: 'live-1',
              eventId: '42',
              artistId: '99',
              artistName: 'Demo Artist',
              broadcasterName: 'Cuco',
              broadcasterPartyId: '7',
              title: 'Front row',
              description: 'Coro final',
              status: 'live',
              playbackUrl: 'https://watch.example.com/live-1',
              whipUrl: 'https://stream.example.com/whip/live-1',
              streamKey: 'live-1',
              viewerCount: 3,
              startedAt: '2026-04-10T22:00:00.000Z',
              lastHeartbeatAt: '2026-04-10T22:00:00.000Z',
            },
          ],
          isLoading: false,
        };
      }

      if (queryKey[0] === 'event-live-followed-artists') {
        return { data: ['99'], isLoading: false };
      }

      return { data: null, isLoading: false };
    });
  });

  it('shows the authoritative RSVP selection, separate counts, and submits the chosen state', async () => {
    render(<EventDetailScreen />);

    await waitFor(() => expect(screen.getAllByRole('radio')[1]?.props.accessibilityState.selected).toBe(true));
    expect(screen.getByText('2 van · 1 interesadas')).toBeTruthy();
    expect(screen.getByLabelText('Mostrar este RSVP en mi perfil').props.value).toBe(false);

    fireEvent.press(screen.getByText('✓ Voy'));
    expect(mockMutate).toHaveBeenCalledWith(expect.objectContaining({
      status: 'GOING', profile: false, intent: 'response', previous: 'INTERESTED',
    }));
  });

  it.each([false, true])('retires a failed guest RSVP after a manual decline unless replaced (%s)', async (replaced) => {
    const storage = jest.mocked(require('@react-native-async-storage/async-storage'));
    const createdAt = Date.now();
    const pending = {
      version: 1, eventId: '42', nonce: 'guest-test-123', status: 'GOING', showOnProfile: false,
      returnTo: '/eventos/42', origin: 'public_event_detail', sharedAttribution: true,
      createdAt, expiresAt: createdAt + 30 * 60 * 1000,
    };
    storage.getItem.mockResolvedValue(JSON.stringify(pending));
    try {
      mockPrevious = null;
      render(<EventDetailScreen />);
      await waitFor(() => expect(mockMutate).toHaveBeenCalledWith(expect.objectContaining({ nonce: pending.nonce })));
      const mutation = mockMutationOptions[0];
      mutation.onSettled?.(); // Automatic write failed.
      fireEvent.press(screen.getAllByRole('radio')[2]);
      const manual = mockMutate.mock.calls[1][0];
      expect(manual.status).toBe('NOT_GOING');
      const nonce = await mutation.onMutate?.(manual);
      expect(nonce).toBe(pending.nonce);
      if (replaced) storage.getItem.mockResolvedValue(JSON.stringify({ ...pending, nonce: 'new-guest-choice' }));
      await act(async () => {
        await mutation.onSuccess?.({ eventId: '42', status: 'NOT_GOING', showOnProfile: false }, manual, nonce);
      });
      const removals = storage.removeItem.mock.calls.filter(([key]: [string]) => key === '@tdf/event-rsvp-intent/v1');
      expect(removals).toHaveLength(replaced ? 0 : 1);
    } finally {
      storage.getItem.mockReset();
    }
  });

  it('keeps the credit as text when no public artist can be verified', () => {
    const standard = useQuery.getMockImplementation()!;
    useQuery.mockImplementation((options) => options.queryKey[0] === 'verified-lineup'
      ? { data: [], isSuccess: true } : standard(options));
    render(<EventDetailScreen />);
    expect(screen.queryByLabelText('Ver artista: Demo Artist')).toBeNull();
    expect(screen.getByText('Demo Artist')).toBeTruthy();
  });

  it('opens the native lineup profile by social artist ID without following automatically', () => {
    render(<EventDetailScreen />);
    fireEvent.press(screen.getByLabelText('Ver artista: Demo Artist'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/artistDetail', params: { artistId: '99' } });
    expect(mockMutate).not.toHaveBeenCalled();
  });

  it.each([
    [null, 'NOT_GOING', true, false],
    [null, 'GOING', true, true],
    ['NOT_GOING', 'INTERESTED', true, true],
    ['INTERESTED', 'GOING', true, false],
    [undefined, 'GOING', true, false],
    [null, 'GOING', false, false],
  ] as const)('observes a shared response from %s to %s, public %s', async (previous, status, visible, converts) => {
    mockPrevious = previous ? { status: previous, showOnProfile: false } : previous;
    mockPublic = visible;
    render(<EventDetailScreen />);
    fireEvent.press(screen.getByText('✓ Voy'));
    const input = mockMutate.mock.calls[0][0];
    const receipt = { eventId: '42', status, showOnProfile: false };
    await act(async () => {
      await mockMutationOptions[0].onSuccess?.(receipt, input);
      await mockMutationOptions[0].onSuccess?.(receipt, input);
    });
    expect(mockSetQueryData).toHaveBeenCalledWith(['event-rsvps', '7', '42'], receipt);
    const conversions = mockCapture.mock.calls.filter(([name]) => name === 'event_shared_visit_to_rsvp');
    expect(conversions).toHaveLength(converts ? 1 : 0);
    expect(mockCapture.mock.calls.some(([name]) => name === 'event_share_prompt_shown')).toBe(converts);
    if (converts) expect(conversions[0][1].rsvp_status).toBe(status === 'GOING' ? 'accepted' : 'maybe');
  });

  it('does not count privacy edits or a late response from a retired session', async () => {
    render(<EventDetailScreen />);
    fireEvent(screen.getByLabelText('Mostrar este RSVP en mi perfil'), 'valueChange', true);
    const input = mockMutate.mock.calls[0][0];
    expect(input.intent).toBe('privacy');
    const receipt = { eventId: '42', status: 'INTERESTED', showOnProfile: true };
    await act(async () => {
      await mockMutationOptions[0].onSuccess?.(receipt, { ...input, previous: null });
      await mockMutationOptions[0].onSuccess?.(receipt, { ...input, intent: 'response', previous: null, stillOwns: () => false });
    });
    expect(mockSetQueryData).toHaveBeenCalledTimes(1);
    expect(mockCapture.mock.calls.some(([name]) => ['event_shared_visit_to_rsvp', 'event_share_prompt_shown'].includes(name))).toBe(false);
  });

  it('renders the social feed when switching to Momentos', () => {
    render(<EventDetailScreen />);

    fireEvent.press(screen.getByText('Momentos (1)'));

    expect(screen.getByText('Momentos del evento')).toBeTruthy();
    expect(screen.getByText('Top Momentos')).toBeTruthy();
    expect(screen.getAllByText('Luces arriba').length).toBeGreaterThan(0);
    expect(screen.getByText('Momento destacado')).toBeTruthy();
    expect(screen.getByText('Conectar')).toBeTruthy();
    expect(screen.getByText('Publicas como Cuco')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Ver foto de Andrea'));
    expect(screen.getByLabelText('Cerrar vista previa')).toBeTruthy();
    expect(screen.getByLabelText('Vista previa de la foto')).toBeTruthy();
  });

  it('binds a successful reaction to the initiating Party first-value boundary', async () => {
    render(<EventDetailScreen />);
    fireEvent.press(screen.getByText('Momentos (1)'));
    fireEvent.press(screen.getByLabelText('Fuego: 1'));

    expect(mockMutate).toHaveBeenCalledWith(expect.objectContaining({
      momentId: 'moment-1',
      ownerPartyId: '7',
    }));

    const reactionOptions = mockMutationOptions[6];
    const result = { source: 'remote', selected: true };
    reactionOptions.onSuccess?.(result, { ownerPartyId: '7' });

    await waitFor(() => expect(mockRecordMomentReactionFirstValue).toHaveBeenCalledWith(
      result,
      '7',
      expect.any(Function),
      expect.objectContaining({ capture: mockCapture }),
    ));
    const stillOwnsParty = mockRecordMomentReactionFirstValue.mock.calls[0][2] as () => boolean;
    expect(stillOwnsParty()).toBe(true);
  });

  it('binds a successful event save to the initiating Party first-value boundary', async () => {
    render(<EventDetailScreen />);
    fireEvent.press(screen.getByText('Guardar evento'));

    expect(mockMutate).toHaveBeenCalledWith({
      targetEventId: '42',
      ownerPartyId: '7',
    });

    const saveOptions = mockMutationOptions[4];
    saveOptions.onSuccess?.(
      { saved: true, serverAcknowledged: true },
      { targetEventId: '42', ownerPartyId: '7' },
    );

    await waitFor(() => expect(mockRecordFirstValueCompletion).toHaveBeenCalledWith(
      '7',
      'event_saved',
      expect.any(Function),
      expect.objectContaining({ capture: mockCapture }),
    ));
    const stillOwnsParty = mockRecordFirstValueCompletion.mock.calls[0][2] as () => boolean;
    expect(stillOwnsParty()).toBe(true);
  });

  it('keeps a failed authenticated upload in the editor without creating a shadow publication', async () => {
    const api = jest.mocked(require('../src/api/events').Events);
    const storage = jest.mocked(require('@react-native-async-storage/async-storage'));
    api.uploadMomentMedia.mockRejectedValue(new Error('Network unavailable'));
    render(<EventDetailScreen />);
    const mutation = mockMutationOptions[5];
    const submission = { ...publicationScope(), caption: 'Keep this draft', media: [{ kind: 'video', uri: 'file:///clip.mp4', mimeType: 'video/mp4' }], optimisticIds: ['pending-1'] };
    const result = await mutation.mutationFn!(submission);
    expect(result).toEqual([{ index: 0, status: 'rejected', message: 'Network unavailable' }]);
    expect(api.createMoment).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
    act(() => mutation.onSuccess!(result, submission));
    await waitFor(() => expect(screen.getByDisplayValue('Keep this draft')).toBeTruthy());
    expect(screen.queryByText(/momento publicado/)).toBeNull();
  });

  it('does not publish an uploaded draft under a different account', async () => {
    const client = require('../src/api/client');
    const previous = client.getAuthToken();
    const api = jest.mocked(require('../src/api/events').Events);
    client.setAuthToken('first-synthetic-account');
    api.uploadMomentMedia.mockImplementationOnce(async () => { client.setAuthToken('second-synthetic-account'); return 'https://assets.persona.test/video.mp4'; });
    try {
      render(<EventDetailScreen />);
      const result = await mockMutationOptions[5].mutationFn!({ ...publicationScope(), caption: 'First account draft', media: [{ kind: 'video', uri: 'file:///clip.mp4', mimeType: 'video/mp4' }], optimisticIds: ['pending-switch'] });
      expect(result).toEqual([expect.objectContaining({ status: 'rejected', message: expect.stringContaining('Tu sesión cambió') })]);
      expect(api.createMoment).not.toHaveBeenCalled();
    } finally { client.setAuthToken(previous); }
  });

  it('revokes the rendered publish action before the replacement session rerenders', async () => {
    const client = require('../src/api/client');
    const picker = require('expo-image-picker');
    const previous = client.getAuthToken();
    client.setAuthToken('first-synthetic-account');
    picker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets: [
      { uri: 'file:///first-account.jpg', type: 'image', mimeType: 'image/jpeg', width: 20, height: 20 },
    ] });
    try {
      render(<EventDetailScreen />);
      fireEvent.press(screen.getByText('Momentos (1)'));
      fireEvent.press(screen.getByText('Compartir'));
      fireEvent.press(screen.getByText('Elegir fotos'));
      await waitFor(() => expect(screen.getByText('1 archivo listo')).toBeTruthy());
      const publish = screen.getByText('Publicar momento');
      client.setAuthToken('second-synthetic-account');
      fireEvent.press(publish);
      expect(mockMutate).not.toHaveBeenCalled();
    } finally { client.setAuthToken(previous); picker.launchImageLibraryAsync.mockReset(); }
  });

  it('does not let a late failure restore the retired caption over a new draft', async () => {
    const client = require('../src/api/client');
    const picker = require('expo-image-picker');
    const previous = client.getAuthToken();
    client.setAuthToken('first-synthetic-account');
    picker.launchImageLibraryAsync.mockResolvedValueOnce({ canceled: false, assets: [
      { uri: 'file:///first-account.jpg', type: 'image', mimeType: 'image/jpeg', width: 20, height: 20 },
    ] });
    try {
      render(<EventDetailScreen />);
      fireEvent.press(screen.getByText('Momentos (1)'));
      fireEvent.press(screen.getByText('Compartir'));
      fireEvent.press(screen.getByText('Elegir fotos'));
      await waitFor(() => expect(screen.getByText('1 archivo listo')).toBeTruthy());
      fireEvent.changeText(screen.getByLabelText('Descripción del momento'), 'First account draft');
      const mutation = mockMutationOptions[5];
      fireEvent.press(screen.getByText('Publicar momento'));
      const submission = mockMutate.mock.calls[0][0];
      expect(submission.stillOwns()).toBe(true);
      client.setAuthToken('second-synthetic-account');
      fireEvent.press(screen.getByText('Compartir'));
      fireEvent.changeText(screen.getByLabelText('Descripción del momento'), 'New current draft');
      act(() => mutation.onSuccess!([{ index: 0, status: 'rejected', message: 'Late network error' }], submission));
      expect(screen.getByDisplayValue('New current draft')).toBeTruthy();
      expect(screen.queryByDisplayValue('First account draft')).toBeNull();
      client.setAuthToken('first-synthetic-account');
      expect(submission.stillOwns()).toBe(false);
    } finally { client.setAuthToken(previous); picker.launchImageLibraryAsync.mockReset(); }
  });

  it('adds several gallery photos with immediate thumbnails and one publish action', async () => {
    imagePicker.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///library/first.jpg',
          type: 'image',
          mimeType: 'image/jpeg',
          width: 2400,
          height: 1600,
          fileName: 'first.jpg',
        },
        {
          uri: 'file:///library/second.heic',
          type: 'image',
          mimeType: 'image/heic',
          width: 3024,
          height: 4032,
          fileName: 'second.heic',
        },
      ],
    });

    render(<EventDetailScreen />);
    fireEvent.press(screen.getByText('Momentos (1)'));
    fireEvent.press(screen.getByText('Compartir'));
    fireEvent.press(screen.getByText('Elegir fotos'));

    await waitFor(() => {
      expect(screen.getByText('2 archivos listos')).toBeTruthy();
      expect(screen.getByLabelText('Foto seleccionada 1')).toBeTruthy();
      expect(screen.getByLabelText('Foto seleccionada 2')).toBeTruthy();
    });

    expect(imagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(expect.objectContaining({
      allowsMultipleSelection: true,
      orderedSelection: true,
      selectionLimit: 6,
      mediaTypes: ['images'],
    }));

    fireEvent.press(screen.getByText('Publicar 2 momentos'));

    expect(mockMutate).toHaveBeenCalledWith(expect.objectContaining({
      caption: '',
      media: expect.arrayContaining([
        expect.objectContaining({ uri: 'file:///library/first.jpg' }),
        expect.objectContaining({ uri: 'file:///library/second.heic' }),
      ]),
      optimisticIds: expect.arrayContaining([
        expect.stringMatching(/^pending-moment-/),
        expect.stringMatching(/^pending-moment-/),
      ]),
    }));
    expect(screen.getByText('Momentos (3)')).toBeTruthy();
    expect(screen.getAllByText('Publicando…')).toHaveLength(2);
  });

  it('renders fanclub live broadcasts for followed event artists', () => {
    render(<EventDetailScreen />);

    fireEvent.press(screen.getByText('En Vivo (1)'));

    expect(screen.getByText('Fanclub en vivo')).toBeTruthy();
    expect(screen.getAllByText('Demo Artist').length).toBeGreaterThan(0);
    expect(screen.getByText('Front row')).toBeTruthy();
    expect(screen.getByText('En vivo')).toBeTruthy();
    expect(screen.getByText('Terminar')).toBeTruthy();
  });
});
