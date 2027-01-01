import React from 'react';
import { Alert, Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import UserProfileScreen from '../app/userProfile';

const mockPush = jest.fn();
const mockMutate = jest.fn();
const mockFetchNextPage = jest.fn();
const mockInvalidateQueries = jest.fn();
const mockSetStringAsync = jest.fn(async (_value: string) => undefined);
const mockCapture = jest.fn();
const mockSetRegionalPreferences = jest.fn();
// Stable like the real provider: a new function per render would reset the draft fields.
const mockNoCatalogItems: never[] = [];
const mockGetCatalogItems = () => mockNoCatalogItems;
const mockRequestAccountDeletion = jest.fn();
let mockInAppDeletion = false;

jest.mock('../src/api/accountDeletion', () => ({
  AccountDeletionRequestError: class AccountDeletionRequestError extends Error {},
  isInAppAccountDeletionEnabled: () => mockInAppDeletion,
  requestAccountDeletion: (input: unknown) => mockRequestAccountDeletion(input),
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: (value: string) => mockSetStringAsync(value),
}));

jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: 'MaterialCommunityIcons',
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, setParams: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('@tanstack/react-query', () => ({
  useQuery: jest.fn(({ queryKey }: { queryKey: unknown[] }) => {
    if (queryKey[0] === 'upcoming-events') return { data: [], isLoading: false };
    if (queryKey[0] === 'saved-event-ids') return { data: { ids: [], source: 'server', pendingCount: 0 }, isLoading: false };
    return { data: null, isLoading: false };
  }),
  useInfiniteQuery: jest.fn(() => ({
    data: {
      pages: [{
        items: [{
          type: 'event_rsvp',
          eventId: '42',
          status: 'GOING',
          title: 'Concierto público',
          startTime: '2030-04-10T20:00:00.000Z',
          timezone: 'America/Guayaquil',
          imageUrl: 'https://images.example.com/poster.jpg',
          venueName: 'Teatro Nacional',
          city: 'Quito',
          workflowStateCode: 'cancelled',
          actionAt: '2026-09-09T12:00:00.000Z',
          canonicalUrl: '/eventos/42',
          canEdit: true,
          canShare: true,
        }],
        nextCursor: 'cursor-2',
      }],
    },
    isLoading: false,
    isError: false,
    hasNextPage: true,
    isFetchingNextPage: false,
    fetchNextPage: mockFetchNextPage,
    refetch: jest.fn(),
  })),
  useMutation: jest.fn(() => ({ mutate: mockMutate, isPending: false })),
  useQueryClient: jest.fn(() => ({ invalidateQueries: mockInvalidateQueries })),
}));

jest.mock('../src/providers/AuthProvider', () => ({
  useAuth: () => ({ token: 'Bearer test-token', partyId: '7', session: { displayName: 'Andrea' } }),
}));

jest.mock('../src/providers/UserSettingsProvider', () => ({
  // Shared pickers read the language without requiring the provider; Spanish by default.
  useOptionalUserSettings: () => undefined,
  useUserSettings: () => ({
    loading: false,
    localeId: 'es-EC',
    locale: 'es-EC',
    currencyId: 'USD',
    currency: 'USD',
    timezone: 'America/Guayaquil',
    countryId: null,
    countryCode: 'EC',
    getCatalogItems: mockGetCatalogItems,
    setRegionalPreferences: mockSetRegionalPreferences,
  }),
}));

jest.mock('../src/theme/ThemeProvider', () => ({
  useAppTheme: () => ({
    colors: { actionPrimary: '#2563eb', textPrimary: '#111827' },
    preferenceId: 'system',
    options: [],
    catalogSource: 'catalog',
    setPreferenceById: jest.fn(),
  }),
}));

jest.mock('../src/analytics/AnalyticsProvider', () => ({
  useAnalytics: () => ({ capture: mockCapture }),
}));

jest.mock('../src/api/artists', () => ({ Artists: { getByParty: jest.fn() } }));
jest.mock('../src/api/events', () => ({
  Events: {
    list: jest.fn(),
    getById: jest.fn(),
    listRSVPFeed: jest.fn(),
    deleteRSVP: jest.fn(),
  },
}));
jest.mock('../src/lib/savedEvents', () => ({
  listSavedEventIds: jest.fn(),
  unsaveEvent: jest.fn(),
}));

describe('User profile RSVP activity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockInAppDeletion = false;
  });

  it('never saves a timezone the phone cannot use and offers the phone zone', () => {
    render(<UserProfileScreen />);
    const input = screen.getByLabelText('Zona horaria');
    expect(input.props.placeholder).toBe('America/Guayaquil');

    fireEvent.changeText(screen.getByLabelText('Buscar país'), '');
    fireEvent.changeText(input, 'Quito/Ecuador');
    fireEvent.press(screen.getByText('Guardar preferencias'));
    expect(screen.getByText('No reconocemos esa zona horaria. Ejemplo: America/Guayaquil')).toBeTruthy();
    expect(mockSetRegionalPreferences).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('Quito/Ecuador')).toBeTruthy();

    fireEvent.press(screen.getByText('Usar la zona de este teléfono'));
    expect(screen.queryByText('No reconocemos esa zona horaria. Ejemplo: America/Guayaquil')).toBeNull();
    fireEvent.press(screen.getByText('Guardar preferencias'));
    expect(mockSetRegionalPreferences).toHaveBeenCalledWith(expect.objectContaining({
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    }));
  });

  it('keeps linking to the public deletion page while in-app intake is off', () => {
    const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    render(<UserProfileScreen />);
    fireEvent.press(screen.getByText('Eliminar mi cuenta'));
    expect(openSpy).toHaveBeenCalledWith('https://www.tdfrecords.net/cuenta/eliminar');
    expect(mockRequestAccountDeletion).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('asks before requesting account deletion in the app and reports that it is not erased yet', async () => {
    mockInAppDeletion = true;
    mockRequestAccountDeletion.mockResolvedValue({ requestId: 'req-1' });
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    render(<UserProfileScreen />);

    fireEvent.press(screen.getByText('Eliminar mi cuenta'));
    expect(mockRequestAccountDeletion).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith('¿Eliminar tu cuenta?', expect.stringContaining('no se puede deshacer'), expect.any(Array));
    const buttons = alertSpy.mock.calls[0]?.[2] as Array<{ text: string; style?: string; onPress?: () => void }>;
    expect(buttons[0]).toMatchObject({ text: 'Cancelar', style: 'cancel' });
    expect(buttons[1]).toMatchObject({ text: 'Solicitar eliminación', style: 'destructive' });

    buttons[1]?.onPress?.();
    await waitFor(() => expect(mockRequestAccountDeletion).toHaveBeenCalledWith({ partyId: '7', locale: 'es-EC' }));
    await waitFor(() => expect(alertSpy).toHaveBeenLastCalledWith('Solicitud recibida', expect.stringContaining('aún no está eliminada')));
    expect(await screen.findByText(/Recibimos tu solicitud de eliminación/)).toBeTruthy();
    alertSpy.mockRestore();
  });

  it('opens the durable sign-out screen from the account action', () => {
    render(<UserProfileScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/auth', params: { confirmSignOut: '1' } });
  });

  it('renders the typed feed and exposes safe open, copy, remove, and pagination actions', async () => {
    render(<UserProfileScreen />);

    fireEvent.press(screen.getByText('Actividad'));

    expect(await screen.findByText('Tu asistencia a eventos')).toBeTruthy();
    expect(screen.getByText('Va a')).toBeTruthy();
    expect(screen.getByText('Concierto público')).toBeTruthy();
    expect(screen.getByText('Teatro Nacional')).toBeTruthy();
    expect(screen.getByText('Cancelado')).toBeTruthy();

    fireEvent.press(screen.getByText('Abrir evento'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/eventDetail', params: { eventId: '42' } });

    fireEvent.press(screen.getByText('Copiar'));
    await waitFor(() => expect(mockSetStringAsync).toHaveBeenCalledTimes(1));
    const copiedUrl = String(mockSetStringAsync.mock.calls[0]?.[0]);
    expect(copiedUrl).toContain('/eventos/42');
    expect(copiedUrl).not.toMatch(/party|user|email|token/i);
    expect(mockCapture).toHaveBeenCalledWith('event_link_copied', expect.objectContaining({
      platform: 'mobile',
      event_id: '42',
      origin: 'profile_feed',
    }));

    // Removing attendance asks first; nothing is sent until it is confirmed.
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    fireEvent.press(screen.getByText('Quitar asistencia'));
    expect(mockMutate).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith('¿Quitar tu asistencia?', expect.stringContaining('Concierto público'), expect.any(Array));
    const buttons = alertSpy.mock.calls[0]?.[2] as Array<{ text: string; style?: string; onPress?: () => void }>;
    expect(buttons.map((button) => button.text)).toEqual(['Cancelar', 'Quitar']);
    buttons[1]?.onPress?.();
    expect(mockMutate).toHaveBeenCalledWith('42');
    alertSpy.mockRestore();

    fireEvent.press(screen.getByText('Cargar más'));
    expect(mockFetchNextPage).toHaveBeenCalledTimes(1);
  });
});
