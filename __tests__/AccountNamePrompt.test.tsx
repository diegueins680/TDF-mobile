import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { http, setAuthToken } from '../src/api/client';
import { isValidAccountName, needsAccountName } from '../src/features/accountName/accountName';
import {
  AccountNameBar,
  AccountNameDialog,
  resetAccountNamePromptForTests,
  useAccountNamePrompt,
} from '../src/features/accountName/AccountNamePrompt';

jest.setTimeout(20_000);

const mockRefreshSession = jest.fn();
let mockAuth: Record<string, unknown>;
let mockLocale = 'es-EC';
jest.mock('../src/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('../src/providers/UserSettingsProvider', () => ({ useUserSettings: () => ({ locale: mockLocale }) }));
jest.mock('../src/theme/ThemeProvider', () => ({ useAppTheme: () => ({ colors: {} }) }));

const signIn = (partyId: string, displayName = 'Cuenta TDF', roles = ['fan']) => {
  const token = `Bearer synthetic-${partyId}`;
  setAuthToken(token);
  mockAuth = { token, partyId, session: { partyId, displayName, roles }, refreshSession: mockRefreshSession };
};

function Harness() {
  const prompt = useAccountNamePrompt();
  return <><Text>contenido</Text><AccountNameBar prompt={prompt} /><AccountNameDialog prompt={prompt} /></>;
}

const profile = {
  fpArtistId: 7,
  fpDisplayName: null,
  fpAvatarUrl: 'https://example.test/a.png',
  fpFavoriteGenres: 'Rock',
  fpFavoriteGenreIds: ['66666666-6666-4666-8666-666666666666'],
  fpBio: 'Bio',
  fpCity: 'Quito',
};

const openAndType = (name: string) => {
  fireEvent.press(screen.getByText('Escribir mi nombre'));
  fireEvent.changeText(screen.getByLabelText('Tu nombre'), name);
};

let getSpy: jest.SpyInstance;
let putSpy: jest.SpyInstance;

beforeEach(() => {
  resetAccountNamePromptForTests();
  mockLocale = 'es-EC';
  mockRefreshSession.mockReset().mockResolvedValue(undefined);
  getSpy = jest.spyOn(http, 'get').mockResolvedValue({ data: profile });
  putSpy = jest.spyOn(http, 'put').mockResolvedValue({ data: { ...profile, fpDisplayName: 'María José' } });
  signIn('7');
});
afterEach(() => {
  setAuthToken(null);
  jest.restoreAllMocks();
});

test('asks only fans and customers that still carry the placeholder', () => {
  expect(needsAccountName('Cuenta TDF', ['fan'])).toBe(true);
  expect(needsAccountName(' Cuenta TDF ', ['Customer'])).toBe(true);
  expect(needsAccountName('Cuenta TDF', ['admin'])).toBe(false);
  expect(needsAccountName('Cuenta TDF Sessions', ['fan'])).toBe(false);
  expect(needsAccountName(null, ['fan'])).toBe(false);
  expect(needsAccountName('Cuenta TDF', undefined)).toBe(false);
});

test('rejects blank, placeholder and oversized names', () => {
  expect(isValidAccountName('  ')).toBe(false);
  expect(isValidAccountName(' Cuenta TDF ')).toBe(false);
  expect(isValidAccountName('a'.repeat(161))).toBe(false);
  expect(isValidAccountName(' María José ')).toBe(true);
});

test('saves the trimmed name, keeps the rest of the profile and refreshes the session', async () => {
  render(<Harness />);
  openAndType('  María José ');
  fireEvent.press(screen.getByText('Guardar nombre'));

  await waitFor(() => expect(mockRefreshSession).toHaveBeenCalledTimes(1));
  expect(putSpy).toHaveBeenCalledWith('/fans/me/profile', {
    fpuDisplayName: 'María José',
    fpuAvatarUrl: profile.fpAvatarUrl,
    fpuFavoriteGenreIds: profile.fpFavoriteGenreIds,
    fpuBio: 'Bio',
    fpuCity: 'Quito',
  }, expect.objectContaining({ headers: { Authorization: 'Bearer synthetic-7' } }));
  expect(screen.queryByTestId('account-name-bar')).toBeNull();
  expect(screen.queryByLabelText('Tu nombre')).toBeNull();
  expect(screen.getByText('contenido')).toBeTruthy();
});

test('never writes over a profile it could not read, and lets the person retry', async () => {
  getSpy.mockRejectedValueOnce(new Error('offline'));
  render(<Harness />);
  openAndType('Ana');
  fireEvent.press(screen.getByText('Guardar nombre'));

  expect(await screen.findByText('No pudimos guardar tu nombre. Intenta de nuevo.')).toBeTruthy();
  expect(putSpy).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Tu nombre').props.value).toBe('Ana');

  fireEvent.press(screen.getByText('Guardar nombre'));
  await waitFor(() => expect(putSpy).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(mockRefreshSession).toHaveBeenCalledTimes(1));
});

test('does not write the name to another account that signed in meanwhile', async () => {
  let resolveProfile: (value: unknown) => void = () => undefined;
  getSpy.mockReturnValueOnce(new Promise((resolve) => { resolveProfile = resolve; }));
  const view = render(<Harness />);
  openAndType('Ana');
  fireEvent.press(screen.getByText('Guardar nombre'));

  signIn('8');
  view.rerender(<Harness />);
  await act(async () => { resolveProfile({ data: profile }); });

  expect(putSpy).not.toHaveBeenCalled();
  expect(mockRefreshSession).not.toHaveBeenCalled();
  // The new account is asked on its own, without the name typed for the first one.
  expect(screen.getByTestId('account-name-bar')).toBeTruthy();
  expect(screen.queryByLabelText('Tu nombre')).toBeNull();
});

test('"Ahora no" survives a remount and applies only to that account', () => {
  const view = render(<Harness />);
  fireEvent.press(screen.getByText('Ahora no'));
  expect(screen.queryByTestId('account-name-bar')).toBeNull();
  view.unmount();

  const again = render(<Harness />);
  expect(screen.queryByTestId('account-name-bar')).toBeNull();
  signIn('8');
  again.rerender(<Harness />);
  expect(screen.getByTestId('account-name-bar')).toBeTruthy();
});

test('stays hidden for named accounts and follows the selected language', () => {
  signIn('7', 'Ana');
  const view = render(<Harness />);
  expect(screen.queryByTestId('account-name-bar')).toBeNull();
  mockLocale = 'en-US';
  signIn('7');
  view.rerender(<Harness />);
  expect(screen.getByText('How should people see you?')).toBeTruthy();
});
