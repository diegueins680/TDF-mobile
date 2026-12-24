import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { CommunityReferralPanel } from '../src/components/CommunityReferralPanel';
import { http, setAuthToken } from '../src/api/client';

jest.mock('../src/theme/ThemeProvider', () => ({ useAppTheme: () => ({ colors: {} }) }));
const code = 'f65269ca-12ab-4904-aad5-3d748acc0581';
const post = jest.spyOn(http, 'post');

beforeEach(() => { setAuthToken('test'); post.mockReset(); });
afterEach(() => { setAuthToken(null); });

function openPanel() {
  render(<CommunityReferralPanel token="test" partyId="1" />);
  fireEvent.press(screen.getByText('Invitaciones de la comunidad'));
}

test('only requests a shareable code on demand', async () => {
  post.mockResolvedValue({ status: 200, data: code });
  openPanel();
  expect(post).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Obtener mi código para invitar'));
  expect(await screen.findByText(code)).toBeTruthy();
  expect(post).toHaveBeenCalledWith('/community-referrals/code', undefined,
    expect.objectContaining({ headers: { Authorization: 'Bearer test' } }));
});

test('changing the code clears consent, and only a confirmed retry reports success', async () => {
  post.mockResolvedValueOnce({ status: 200 }).mockResolvedValueOnce({ status: 204 });
  openPanel();
  const field = screen.getByLabelText('Código de quien te invitó');
  const toggle = screen.getByRole('switch');
  fireEvent.changeText(field, code);
  fireEvent(toggle, 'valueChange', true);
  fireEvent.changeText(field, ' ' + code);
  fireEvent.press(screen.getByText('Registrar referido'));
  expect(post).not.toHaveBeenCalled();
  fireEvent(toggle, 'valueChange', true);
  fireEvent.press(screen.getByText('Registrar referido'));
  expect(await screen.findByText(/No se confirmó/)).toBeTruthy();
  fireEvent.press(screen.getByText('Registrar referido'));
  expect(await screen.findByText('Registramos tu referido.')).toBeTruthy();
  expect(post).toHaveBeenLastCalledWith('/community-referrals/claim',
    { referralToken: code, consentToAttribution: true }, expect.anything());
});

test('an account change discards an outstanding code response', async () => {
  post.mockImplementation(async () => {
    setAuthToken('next-account');
    return { status: 200, data: code };
  });
  openPanel();
  fireEvent.press(screen.getByText('Obtener mi código para invitar'));
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(code)).toBeNull();
});
