import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react-native';
import MyTicketsScreen from '../app/tickets';
import { Events } from '../src/api/events';

let mockEpoch = 1;
let mockPartyId: string | null = null;
const mockLoadTicketWallet = jest.fn();
const mockSaveTicketWallet = jest.fn();
jest.mock('../src/lib/ticketWalletCache', () => ({
  ...jest.requireActual('../src/lib/ticketWalletCache'),
  loadTicketWallet: (...args: unknown[]) => mockLoadTicketWallet(...args),
  saveTicketWallet: (...args: unknown[]) => mockSaveTicketWallet(...args),
}));

beforeEach(() => {
  mockPartyId = null;
  mockLoadTicketWallet.mockReset().mockResolvedValue(null);
  mockSaveTicketWallet.mockReset().mockResolvedValue(true);
});
jest.mock('../src/providers/AuthProvider', () => ({
  useAuth: () => ({ token: 'test', loading: false, sessionEpoch: mockEpoch, partyId: mockPartyId }),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));
jest.mock('expo-router', () => ({ useRouter: () => ({}) }));
jest.mock('../src/analytics/AnalyticsProvider', () => ({ useAnalytics: () => ({ screen: jest.fn() }) }));
jest.mock('../src/api/events', () => ({ Events: { list: jest.fn(), listMyTickets: jest.fn(), listMyTicketOrders: jest.fn() } }));
jest.mock('react-native-qrcode-svg', () => 'QRCode');
jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'Icon' }));
jest.mock('../src/theme/ThemeProvider', () => ({ useAppTheme: () => ({ colors: {} }) }));

it('shows a received credential with no purchases and clears it when the session changes', async () => {
  jest.mocked(Events.listMyTicketOrders).mockResolvedValue([]);
  jest.mocked(Events.list).mockResolvedValue([]);
  jest.mocked(Events.listMyTickets).mockResolvedValueOnce([{
    id: '9', eventId: '7', tierId: '2', orderId: '3', status: 'issued', code: 'TDF-RECEIVED',
  }]).mockResolvedValue([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const tree = () => <QueryClientProvider client={client}><MyTicketsScreen /></QueryClientProvider>;
  const view = render(tree());
  expect(await screen.findByText('TDF-RECEIVED')).toBeTruthy();
  expect(screen.queryByText('Aún no tienes entradas')).toBeNull();
  mockEpoch++;
  view.rerender(tree());
  expect(screen.queryByText('TDF-RECEIVED')).toBeNull();
  expect(await screen.findByText('Aún no tienes entradas')).toBeTruthy();
  view.unmount();
  client.clear();
}, 30000);

it('renders a retained purchase credential only once when both reads include it', async () => {
  const ticket = { id: '8', eventId: '3', tierId: '4', orderId: '1', status: 'issued', code: 'TDF-RETAINED' };
  jest.mocked(Events.listMyTickets).mockResolvedValue([ticket]);
  jest.mocked(Events.listMyTicketOrders).mockResolvedValue([{
    id: '1', eventId: '3', tierId: '4', status: 'paid', tickets: [ticket],
    amountCents: 3500, quantity: 1, currency: 'USD',
  }]);
  jest.mocked(Events.list).mockResolvedValue([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const view = render(<QueryClientProvider client={client}><MyTicketsScreen /></QueryClientProvider>);
  expect(await screen.findByLabelText(/Orden /)).toBeTruthy();
  expect(screen.getAllByText('TDF-RETAINED')).toHaveLength(1);
  view.unmount();
  client.clear();
});

it('shows the saved tickets with an offline banner when the server cannot be reached', async () => {
  mockPartyId = '7';
  const ticket = { id: '8', eventId: '3', tierId: '4', orderId: '1', status: 'issued', code: 'TDF-SAVED' };
  mockLoadTicketWallet.mockResolvedValue({
    savedAt: '2026-12-10T12:00:00.000Z',
    orders: [{ id: '1', eventId: '3', tierId: '4', status: 'paid', tickets: [ticket], amountCents: 3500, quantity: 1, currency: 'USD' }],
    heldTickets: [],
    events: { 3: { title: 'TDF Showcase', startTime: '2026-12-13T01:00:00.000Z', venueName: 'Sala TDF', timezone: 'America/Guayaquil' } },
  });
  jest.mocked(Events.listMyTicketOrders).mockRejectedValue(new Error('Network Error'));
  jest.mocked(Events.listMyTickets).mockRejectedValue(new Error('Network Error'));
  jest.mocked(Events.list).mockRejectedValue(new Error('Network Error'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const view = render(<QueryClientProvider client={client}><MyTicketsScreen /></QueryClientProvider>);

  expect(await screen.findByText('Sin conexión: mostrando tus entradas guardadas')).toBeTruthy();
  expect(screen.getByText('TDF-SAVED')).toBeTruthy();
  expect(screen.getByText('TDF Showcase')).toBeTruthy();
  expect(screen.getByText('Reintentar')).toBeTruthy();
  expect(mockLoadTicketWallet).toHaveBeenCalledWith('7', 'test');
  // A failed read must never overwrite the saved wallet.
  expect(mockSaveTicketWallet).not.toHaveBeenCalled();
  view.unmount();
  client.clear();
}, 30000);

it('opens the saved tickets after reopening without signal, before the account is known', async () => {
  mockPartyId = null;
  const ticket = { id: '8', eventId: '3', tierId: '4', orderId: '1', status: 'issued', code: 'TDF-DOOR' };
  mockLoadTicketWallet.mockResolvedValue({
    savedAt: '2026-12-10T12:00:00.000Z',
    orders: [{ id: '1', eventId: '3', tierId: '4', status: 'paid', tickets: [ticket], amountCents: 3500, quantity: 1, currency: 'USD' }],
    heldTickets: [],
    events: { 3: { title: 'TDF Showcase', startTime: '2026-12-13T01:00:00.000Z', venueName: 'Sala TDF', timezone: 'America/Guayaquil' } },
  });
  jest.mocked(Events.listMyTicketOrders).mockRejectedValue(new Error('Network Error'));
  jest.mocked(Events.listMyTickets).mockRejectedValue(new Error('Network Error'));
  jest.mocked(Events.list).mockRejectedValue(new Error('Network Error'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const view = render(<QueryClientProvider client={client}><MyTicketsScreen /></QueryClientProvider>);

  expect(await screen.findByText('Sin conexión: mostrando tus entradas guardadas')).toBeTruthy();
  expect(screen.getByText('TDF-DOOR')).toBeTruthy();
  expect(mockLoadTicketWallet).toHaveBeenCalledWith(null, 'test');
  expect(mockSaveTicketWallet).not.toHaveBeenCalled();
  view.unmount();
  client.clear();
}, 30000);

it('saves the wallet for the signed-in buyer after a successful read', async () => {
  mockPartyId = '7';
  const ticket = { id: '8', eventId: '3', tierId: '4', orderId: '1', status: 'issued', code: 'TDF-LIVE' };
  jest.mocked(Events.listMyTickets).mockResolvedValue([ticket]);
  jest.mocked(Events.listMyTicketOrders).mockResolvedValue([{
    id: '1', eventId: '3', tierId: '4', status: 'paid', tickets: [ticket], amountCents: 3500, quantity: 1, currency: 'USD',
  }]);
  jest.mocked(Events.list).mockResolvedValue([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const view = render(<QueryClientProvider client={client}><MyTicketsScreen /></QueryClientProvider>);

  expect(await screen.findByText('TDF-LIVE')).toBeTruthy();
  await waitFor(() => expect(mockSaveTicketWallet).toHaveBeenCalledWith('7', expect.objectContaining({
    orders: [expect.objectContaining({ id: '1' })],
  }), 'test'));
  expect(screen.queryByText('Sin conexión: mostrando tus entradas guardadas')).toBeNull();
  view.unmount();
  client.clear();
}, 30000);

it('saves the purchases when the tickets held in the person\'s name cannot be read', async () => {
  mockPartyId = '7';
  const held = { id: '9', eventId: '5', tierId: '6', orderId: '2', status: 'issued', code: 'TDF-RECEIVED' };
  mockLoadTicketWallet.mockResolvedValue({
    savedAt: '2026-12-10T12:00:00.000Z', orders: [], heldTickets: [held],
    events: { 5: { title: 'TDF Showcase' } },
  });
  const ticket = { id: '8', eventId: '3', tierId: '4', orderId: '1', status: 'issued', code: 'TDF-BOUGHT' };
  jest.mocked(Events.listMyTicketOrders).mockResolvedValue([{
    id: '1', eventId: '3', tierId: '4', status: 'paid', tickets: [ticket], amountCents: 3500, quantity: 1, currency: 'USD',
  }]);
  // The server answers 404 when it does not offer this list yet.
  jest.mocked(Events.listMyTickets).mockRejectedValue(new Error('Request failed with status code 404'));
  jest.mocked(Events.list).mockResolvedValue([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const view = render(<QueryClientProvider client={client}><MyTicketsScreen /></QueryClientProvider>);

  expect(await screen.findByText('TDF-BOUGHT')).toBeTruthy();
  await waitFor(() => expect(mockSaveTicketWallet).toHaveBeenCalledWith('7', expect.objectContaining({
    orders: [expect.objectContaining({ id: '1' })],
    heldTickets: [expect.objectContaining({ id: '9' })],
  }), 'test'));
  // A purchase that loaded is not an offline view.
  expect(screen.queryByText('Sin conexión: mostrando tus entradas guardadas')).toBeNull();
  view.unmount();
  client.clear();
}, 30000);

it('does not save while the purchases themselves cannot be read', async () => {
  mockPartyId = '7';
  jest.mocked(Events.listMyTicketOrders).mockRejectedValue(new Error('Network Error'));
  jest.mocked(Events.listMyTickets).mockRejectedValue(new Error('Request failed with status code 404'));
  jest.mocked(Events.list).mockResolvedValue([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const view = render(<QueryClientProvider client={client}><MyTicketsScreen /></QueryClientProvider>);

  expect(await screen.findByText('No pudimos cargar tus entradas')).toBeTruthy();
  expect(mockSaveTicketWallet).not.toHaveBeenCalled();
  view.unmount();
  client.clear();
}, 30000);
