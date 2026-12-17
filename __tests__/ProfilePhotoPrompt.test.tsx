import React from 'react';
import { Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AxiosError, AxiosHeaders } from 'axios';

import { Platform } from 'react-native';

import { FanProfiles } from '../src/api/fanProfile';
import { http, setAuthToken } from '../src/api/client';
import {
  PROFILE_PHOTO_SNOOZE_MS,
  canSaveFanProfile,
  centredSquare,
  isProfilePhotoSnoozed,
  needsProfilePhoto,
  prepareProfilePhoto,
} from '../src/features/profilePhoto/profilePhoto';
import {
  ProfilePhotoBar,
  ProfilePhotoSheet,
  initialsOf,
  resetProfilePhotoPromptForTests,
  useProfilePhotoPrompt,
} from '../src/features/profilePhoto/ProfilePhotoPrompt';

jest.setTimeout(20_000);

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  CameraType: { front: 'front', back: 'back' },
}));

let mockAuth: Record<string, unknown>;
let mockLocale = 'es-EC';
jest.mock('../src/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('../src/providers/UserSettingsProvider', () => ({ useUserSettings: () => ({ locale: mockLocale }) }));
jest.mock('../src/theme/ThemeProvider', () => ({ useAppTheme: () => ({ colors: {} }) }));

const picker = ImagePicker as jest.Mocked<typeof ImagePicker>;
const manipulate = ImageManipulator.manipulateAsync as jest.MockedFunction<typeof ImageManipulator.manipulateAsync>;

const signIn = (partyId: string, displayName = 'Ana María Paz', roles = ['fan']) => {
  const token = `Bearer synthetic-${partyId}`;
  setAuthToken(token);
  mockAuth = { token, partyId, session: { partyId, displayName, roles } };
};

function Harness({ blocked = false }: { blocked?: boolean }) {
  const prompt = useProfilePhotoPrompt({ blocked });
  return <><Text>contenido</Text><ProfilePhotoBar prompt={prompt} /><ProfilePhotoSheet prompt={prompt} /></>;
}

const profile = (partyId = 7, avatar: string | null = null) => ({
  fpArtistId: partyId,
  fpDisplayName: 'Ana',
  fpAvatarUrl: avatar,
  fpFavoriteGenres: null,
  fpFavoriteGenreIds: [],
  fpBio: null,
  fpCity: null,
});

const httpError = (status: number) => new AxiosError('failed', String(status), undefined, undefined, {
  status, statusText: '', headers: {}, config: { headers: new AxiosHeaders() }, data: {},
});

let getSpy: jest.SpyInstance;
let postSpy: jest.SpyInstance;

beforeEach(async () => {
  resetProfilePhotoPromptForTests();
  await AsyncStorage.clear();
  mockLocale = 'es-EC';
  getSpy = jest.spyOn(http, 'get').mockImplementation(async () => ({ data: profile() }));
  postSpy = jest.spyOn(http, 'post').mockResolvedValue({ data: profile(7, 'https://example.test/avatars/7/a.jpg') });
  picker.launchImageLibraryAsync.mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///picked.jpg', width: 1200, height: 900 } as ImagePicker.ImagePickerAsset],
  });
  picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true } as ImagePicker.CameraPermissionResponse);
  picker.launchCameraAsync.mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///camera.jpg', width: 900, height: 900 } as ImagePicker.ImagePickerAsset],
  });
  manipulate.mockResolvedValue({ uri: 'file:///prepared.jpg', width: 512, height: 512 });
  signIn('7');
});
afterEach(() => {
  setAuthToken(null);
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test('asks only fans and customers whose own profile has no photo', () => {
  expect(canSaveFanProfile(['Fan'])).toBe(true);
  expect(canSaveFanProfile([' customer '])).toBe(true);
  expect(canSaveFanProfile(['admin'])).toBe(false);
  expect(canSaveFanProfile(undefined)).toBe(false);
  expect(needsProfilePhoto(profile(7), '7')).toBe(true);
  expect(needsProfilePhoto(profile(7, '  '), '7')).toBe(true);
  expect(needsProfilePhoto(profile(7, 'https://example.test/a.jpg'), '7')).toBe(false);
  expect(needsProfilePhoto(profile(8), '7')).toBe(false);
  expect(needsProfilePhoto(null, '7')).toBe(false);
});

test('builds initials and a centred square', () => {
  expect(initialsOf(' ana  maría paz ')).toBe('AP');
  expect(initialsOf('Ñandú')).toBe('Ñ');
  expect(initialsOf('')).toBe('');
  expect(centredSquare(1200, 900)).toEqual({ originX: 150, originY: 0, width: 900, height: 900 });
  expect(centredSquare(900, 1200)).toEqual({ originX: 0, originY: 150, width: 900, height: 900 });
});

test('crops a picture the picker left rectangular and shrinks it to 512 px', async () => {
  await prepareProfilePhoto({ uri: 'file:///x.jpg', width: 1200, height: 900 });
  expect(manipulate).toHaveBeenCalledWith('file:///x.jpg', [
    { crop: { originX: 150, originY: 0, width: 900, height: 900 } },
    { resize: { width: 512, height: 512 } },
  ], { compress: 0.85, format: 'jpeg' });
});

test('picks from the gallery, shows the photo in a circle and uploads it', async () => {
  render(<Harness />);
  fireEvent.press(await screen.findByText('Agregar foto'));
  expect(screen.getByText('Ponle cara a tu perfil')).toBeTruthy();

  fireEvent.press(screen.getByText('Elegir de la galería'));
  expect(await screen.findByText('¿Usamos esta foto?')).toBeTruthy();
  expect(picker.launchImageLibraryAsync).toHaveBeenCalledWith(expect.objectContaining({ allowsEditing: true, aspect: [1, 1] }));
  expect(screen.getByTestId('profile-photo-preview').props.source).toEqual({ uri: 'file:///prepared.jpg' });

  fireEvent.press(screen.getByText('Usar esta foto'));
  expect(await screen.findByText('¡Tu foto está lista!')).toBeTruthy();
  const [path, form, config] = postSpy.mock.calls[0];
  expect(path).toBe('/fans/me/profile/avatar');
  expect(form).toBeInstanceOf(FormData);
  expect(config.headers).toEqual({ Authorization: 'Bearer synthetic-7', 'Content-Type': 'multipart/form-data' });

  fireEvent.press(screen.getByText('Listo'));
  expect(screen.queryByTestId('profile-photo-bar')).toBeNull();
  expect(screen.queryByText('¡Tu foto está lista!')).toBeNull();
});

test('explains a refused camera and offers Settings', async () => {
  picker.requestCameraPermissionsAsync.mockResolvedValueOnce({ granted: false } as ImagePicker.CameraPermissionResponse);
  render(<Harness />);
  fireEvent.press(await screen.findByText('Agregar foto'));
  fireEvent.press(screen.getByText('Tomar foto'));
  expect(await screen.findByText(/no tiene permiso para usar la cámara/)).toBeTruthy();
  expect(screen.getByText('Abrir ajustes')).toBeTruthy();
  expect(picker.launchCameraAsync).not.toHaveBeenCalled();
});

test('keeps the chosen photo after a failed upload so the person can retry', async () => {
  postSpy.mockRejectedValueOnce(httpError(500));
  render(<Harness />);
  fireEvent.press(await screen.findByText('Agregar foto'));
  fireEvent.press(screen.getByText('Elegir de la galería'));
  fireEvent.press(await screen.findByText('Usar esta foto'));
  expect(await screen.findByText(/No pudimos guardar tu foto/)).toBeTruthy();
  expect(screen.getByTestId('profile-photo-preview')).toBeTruthy();

  fireEvent.press(screen.getByText('Usar esta foto'));
  expect(await screen.findByText('¡Tu foto está lista!')).toBeTruthy();
});

test('stops asking when the server has no upload route yet', async () => {
  postSpy.mockRejectedValueOnce(httpError(404));
  const view = render(<Harness />);
  fireEvent.press(await screen.findByText('Agregar foto'));
  fireEvent.press(screen.getByText('Elegir de la galería'));
  fireEvent.press(await screen.findByText('Usar esta foto'));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(screen.queryByTestId('profile-photo-bar')).toBeNull();
  expect(screen.queryByText('Usar esta foto')).toBeNull();
  view.unmount();

  signIn('8');
  render(<Harness />);
  await act(async () => { await Promise.resolve(); });
  expect(screen.queryByTestId('profile-photo-bar')).toBeNull();
});

test('"Ahora no" waits seven days for that account only', async () => {
  const view = render(<Harness />);
  fireEvent.press(await screen.findByText('Ahora no'));
  expect(screen.queryByTestId('profile-photo-bar')).toBeNull();
  await waitFor(async () => expect(await isProfilePhotoSnoozed('7')).toBe(true));
  expect(await isProfilePhotoSnoozed('7', Date.now() + PROFILE_PHOTO_SNOOZE_MS + 1)).toBe(false);
  view.unmount();

  resetProfilePhotoPromptForTests();
  render(<Harness />);
  await act(async () => { await Promise.resolve(); });
  expect(screen.queryByTestId('profile-photo-bar')).toBeNull();

  getSpy.mockImplementation(async () => ({ data: profile(8) }));
  signIn('8');
  render(<Harness />);
  expect(await screen.findByTestId('profile-photo-bar')).toBeTruthy();
});

test('waits for the name prompt, skips accounts with a photo and follows the language', async () => {
  const view = render(<Harness blocked />);
  await act(async () => { await Promise.resolve(); });
  expect(getSpy).not.toHaveBeenCalled();
  expect(screen.queryByTestId('profile-photo-bar')).toBeNull();
  view.unmount();

  getSpy.mockImplementation(async () => ({ data: profile(7, 'https://example.test/a.jpg') }));
  const withPhoto = render(<Harness />);
  await waitFor(() => expect(getSpy).toHaveBeenCalled());
  expect(screen.queryByTestId('profile-photo-bar')).toBeNull();
  withPhoto.unmount();

  getSpy.mockImplementation(async () => ({ data: profile(9) }));
  mockLocale = 'en-US';
  signIn('9');
  render(<Harness />);
  expect(await screen.findByText('Add a profile photo')).toBeTruthy();
});

test('sends a real file from the web build', async () => {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'web' });
  const photo = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });
  const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({ blob: async () => photo } as Response);
  const append = jest.spyOn(FormData.prototype, 'append');
  try {
    await FanProfiles.uploadAvatar('Bearer synthetic-7', 'blob:https://app.test/photo');
    expect(fetchSpy).toHaveBeenCalledWith('blob:https://app.test/photo');
    const [field, value, name] = append.mock.calls[0];
    expect(field).toBe('file');
    expect(value).toBeInstanceOf(Blob);
    expect(name).toBe('profile-photo.jpg');
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => original });
  }
});
