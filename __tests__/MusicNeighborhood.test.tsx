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
