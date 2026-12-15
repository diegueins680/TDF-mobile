import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react-native';
import MyTicketsScreen from '../app/tickets';
import { Events } from '../src/api/events';

let mockEpoch = 1;
jest.mock('../src/providers/AuthProvider', () => ({
  useAuth: () => ({ token: 'test', loading: false, sessionEpoch: mockEpoch }),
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
