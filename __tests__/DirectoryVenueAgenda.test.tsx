import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Directory } from '../src/api/directory';
import { DirectoryPublicDetailScreen } from '../src/components/DirectoryPublicDetailScreen';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('expo-linking', () => ({ createURL: (path: string) => path }));
jest.mock('../src/providers/AuthProvider', () => ({ useAuth: () => ({ token: null }) }));
jest.mock('../src/analytics/AnalyticsProvider', () => ({ useAnalytics: () => ({}) }));
jest.mock('../src/theme/ThemeProvider', () => ({ useAppTheme: () => ({ colors: {} }) }));
jest.mock('../src/features/interactions/InteractionBar', () => ({ InteractionBar: () => null }));
jest.mock('../src/components/DirectoryPreviewImage', () => ({ DirectoryPreviewImage: () => null }));
jest.mock('../src/api/directory', () => ({ Directory: { venue: jest.fn(), venueUpcomingEvents: jest.fn(), managedProfiles: jest.fn(), managedClassifieds: jest.fn() } }));

// Drive React Query notifications and the venue refresh interval on the test clock.
beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

it('opens the listed event and isolates the next venue’s empty and failed agenda', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const venue = (id: string) => (
    <QueryClientProvider client={client}><DirectoryPublicDetailScreen kind="venue" identifier={id} /></QueryClientProvider>
  );
  jest.mocked(Directory.venue).mockImplementation(async id => ({ id: Number(id), name: `Sala ${id}`, location: {}, canonicalUrl: `/venues/${id}` }));
  const agenda = jest.mocked(Directory.venueUpcomingEvents);
  agenda.mockResolvedValueOnce([{ id: '301', title: 'Sesión de cuerdas', startTime: '2030-06-02T02:00:00Z', timezone: 'Europe/Madrid' }])
    .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
  const view = render(venue('22'));
  fireEvent.press(await screen.findByText('Sesión de cuerdas'));
  expect(agenda).toHaveBeenCalledWith('22', expect.anything());
  expect(mockPush).toHaveBeenCalledWith('/directory/event/301');

  view.rerender(venue('83'));
  fireEvent.press(await screen.findByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText('Por ahora no hay eventos públicos programados.')).toBeTruthy();
  expect(screen.getByText('Sala 83')).toBeTruthy();
  expect(screen.queryByText('Sesión de cuerdas')).toBeNull();
  expect(agenda.mock.calls.map(([id]) => id)).toEqual(['22', '83', '83']);
  view.unmount();
  client.clear();
});
