import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Screen from '../app/musicNeighborhood';

const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('../src/api/client', () => ({ get: async () => ({discoverable:true,personalized:true,revision:0}), http: { get: (...a: unknown[]) => mockGet(...a), post: (...a: unknown[]) => mockPost(...a) },
  captureAuthSession: () => ({}), authSessionRequestConfig: () => ({}) }));
jest.mock('../src/providers/AuthProvider', () => ({ useAuth: () => ({ partyId: '1', token: 'fixture' }) }));
jest.mock('../src/theme/ThemeProvider', () => ({ useAppTheme: () => ({ colors: {} }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'fixture-follow' }));

jest.setTimeout(25000);
test('explores an artist neighborhood and follows the drummer from the same screen', async () => {
  let followed = false;
  mockGet.mockImplementation(async (path: string) => {
    const neighbor = path.includes('center=2');
    return { data: { center: neighbor ? 'Luna' : 'Yo', preferences: null, items: [{
      partyId: neighbor ? 3 : 2, displayName: neighbor ? 'Sol' : 'Luna', edge: true, genre: true,
      listening: false, skill: false, fit: 1, mutual: 0, following: neighbor ? followed : true, revision: 4,
    }] } };
  });
  mockPost.mockImplementation(async () => { followed = true; });
  const ui = render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{gcTime:0},mutations:{gcTime:0}}})}><Screen/></QueryClientProvider>);
  fireEvent.press(await ui.findByText('Explorar Luna'));
  fireEvent.press(await ui.findByText('Girar derecha'));
  fireEvent.press(await ui.findByText('Seguir Sol'));
  await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/social/v2/relationships/3',
    { operation:'follow', expectedRevision:4, requestKey:'fixture-follow' },{}));
  expect(await ui.findByText('Siguiendo Sol')).toBeTruthy();
});

test('answers a request to follow and asks before following a private profile', async () => {
  const client = jest.requireMock('../src/api/client') as { get: unknown };
  const original = client.get;
  client.get = async () => ({ discoverable: true, personalized: true, revision: 2, private: true, privateAllowed: true,
    followRequests: [{ partyId: 9, displayName: 'Mar', revision: 6, following: false }] });
  mockPost.mockReset();
  mockPost.mockResolvedValue({});
  mockGet.mockImplementation(async () => ({ data: { center: 'Yo', preferences: null, items: [
    { partyId: 5, displayName: 'Rio', edge: false, genre: true, listening: false, skill: false, fit: 1, mutual: 0,
      following: false, revision: 3, private: true, followRequested: false },
    { partyId: 6, displayName: 'Val', edge: false, genre: true, listening: false, skill: false, fit: 1, mutual: 0,
      following: false, revision: 1, private: true, followRequested: true }] } }));
  try {
    const ui = render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{gcTime:0},mutations:{gcTime:0}}})}><Screen/></QueryClientProvider>);
    expect(await ui.findByText('Mar quiere seguirte.')).toBeTruthy();
    expect(await ui.findByText('Solicitud enviada a Val')).toBeTruthy();
    fireEvent.press(await ui.findByText('Aprobar a Mar'));
    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/social/v2/relationships/9',
      { operation:'approve', expectedRevision:6, requestKey:'fixture-follow' },{}));
    fireEvent.press(await ui.findByText('Solicitar seguir a Rio'));
    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/social/v2/relationships/5',
      { operation:'follow', expectedRevision:3, requestKey:'fixture-follow' },{}));
  } finally {
    client.get = original;
  }
});
