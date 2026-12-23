import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { manipulateAsync } from 'expo-image-manipulator';
import { Image, Platform } from 'react-native';

import { redirectSystemPath } from '../app/+native-intent';
import { ArtistPhotoUploadError, ArtistPhotos } from '../src/api/artistPhotos';
import { AuthSessionChangedError, captureAuthSession, setAuthToken } from '../src/api/client';
import { ArtistProfilePhotos } from '../src/components/ArtistProfilePhotos';
import {
  artistPhotoResizeAction,
  prepareArtistPhoto,
  sharedPhotoUris,
  uploadArtistPhotoBatch,
} from '../src/lib/artistPhotoUpload';
import { parseSharedPhotoBatch } from '../src/lib/sharedPhotoBatch';
import { mobileDeepLinkTarget } from '../src/navigation/deepLinks';

const BATCH = '0b6f6c1e-8f0a-4f6e-9d55-2f4a7a0c9e11';
const CACHE = 'file:///data/user/0/com.tdf.records/cache/';
const mockInvalidate = jest.fn(async () => undefined);
let mockPhotosQuery: { data?: unknown; isError: boolean; isLoading: boolean };

jest.mock('expo', () => ({
  requireOptionalNativeModule: () => ({ cacheDirectory: 'file:///data/user/0/com.tdf.records/cache/' }),
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('@tanstack/react-query', () => ({
  useQuery: () => mockPhotosQuery,
  useQueryClient: () => ({ invalidateQueries: mockInvalidate }),
}));
jest.mock('../src/theme/ThemeProvider', () => ({
  useAppTheme: () => ({ colors: { textPrimary: '#fff', textSecondary: '#aaa', actionPrimary: '#06f' } }),
}));
jest.mock('../src/api/client', () => ({
  ...jest.requireActual('../src/api/client'),
  get: jest.fn(),
  del: jest.fn(),
}));

const photo = (id: number) => ({
  appPhotoId: id,
  appArtistId: 7,
  appPublicUrl: `https://api.tdfrecords.net/assets/serve/artists/7/photos/${id}.jpg`,
  appCreatedAt: '2026-12-05T00:00:00Z',
});

describe('photos shared to the artist profile', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPhotosQuery = { data: [], isError: false, isLoading: false };
    setAuthToken('session');
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('routes the native share link to the profile with only a validated batch', () => {
    const expected = `/userProfile?sharedPhotoBatch=${BATCH}&sharedPhotoCount=9`;
    expect(mobileDeepLinkTarget(`tdf://share-photos/${BATCH}?count=9`, '/')).toBe(expected);
    expect(redirectSystemPath({ path: `tdf://share-photos/${BATCH}?count=9`, initial: true })).toBe(expected);
    expect(redirectSystemPath({ path: `tdf://share-photos/${BATCH}?count=9`, initial: false })).toBe(expected);
    expect(redirectSystemPath({ path: 'tdf://share-photos', initial: true })).toBe('/userProfile');
    for (const forged of [
      'tdf://share-photos/..%2F..%2Ffiles?count=2',
      `tdf://share-photos/${BATCH}?count=31`,
      `tdf://share-photos/${BATCH}?count=0`,
      `tdf://share-photos/${BATCH.toUpperCase()}?count=2`,
    ]) {
      const target = mobileDeepLinkTarget(forged, '/');
      expect(target === '/userProfile' || target === null).toBe(true);
    }
    // Extra parameters never reach the screen.
    expect(mobileDeepLinkTarget(`tdf://share-photos/${BATCH}?count=2&path=file:///data/secret`, '/'))
      .toBe(`/userProfile?sharedPhotoBatch=${BATCH}&sharedPhotoCount=2`);
  });

  it('rebuilds file locations from the batch id alone', () => {
    expect(parseSharedPhotoBatch(BATCH, '2')).toEqual({ batchId: BATCH, count: 2 });
    expect(parseSharedPhotoBatch('../secret', '2')).toBeNull();
    expect(parseSharedPhotoBatch(BATCH, '2.5')).toBeNull();
    expect(parseSharedPhotoBatch(BATCH, undefined)).toBeNull();
    expect(sharedPhotoUris({ batchId: BATCH, count: 2 })).toEqual([
      `${CACHE}shared-photos/${BATCH}/0`,
      `${CACHE}shared-photos/${BATCH}/1`,
    ]);
    expect(sharedPhotoUris({ batchId: BATCH, count: 2 }, null)).toEqual([]);
  });

  it('bounds large photos and re-encodes them as JPEG', async () => {
    expect(artistPhotoResizeAction({ width: 4000, height: 3000 })).toEqual({ resize: { width: 2048 } });
    expect(artistPhotoResizeAction({ width: 3000, height: 4000 })).toEqual({ resize: { height: 2048 } });
    expect(artistPhotoResizeAction({ width: 1200, height: 800 })).toBeNull();
    expect(artistPhotoResizeAction(null)).toEqual({ resize: { width: 2048 } });

    jest.spyOn(Image, 'getSize').mockImplementation((_uri, success) => success(4000, 3000));
    (manipulateAsync as jest.Mock).mockResolvedValue({ uri: 'file:///cache/out.jpg', width: 2048, height: 1536 });
    await expect(prepareArtistPhoto('file:///cache/in', 2)).resolves.toEqual({
      uri: 'file:///cache/out.jpg', mimeType: 'image/jpeg', fileName: 'foto-3.jpg',
    });
    expect(manipulateAsync).toHaveBeenCalledWith('file:///cache/in', [{ resize: { width: 2048 } }], { compress: 0.85, format: 'jpeg' });
  });

  it('keeps going after one failed photo and stops when the server refuses the account', async () => {
    const prepare = async (uri: string) => ({ uri, mimeType: 'image/jpeg' as const, fileName: 'f.jpg' });
    const assertSession = () => undefined;
    const upload = jest.fn()
      .mockResolvedValueOnce(photo(1))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(photo(3));
    const progress: number[] = [];
    const partial = await uploadArtistPhotoBatch(['a', 'b', 'c'], { prepare, upload, assertSession, onProgress: (done) => progress.push(done) });
    expect(partial.uploaded.map((item) => item.appPhotoId)).toEqual([1, 3]);
    expect(partial.failedUris).toEqual(['b']);
    expect(partial.blocked).toBeNull();
    expect(progress).toEqual([0, 1, 2, 3]);

    const refused = jest.fn()
      .mockResolvedValueOnce(photo(1))
      .mockRejectedValueOnce(new ArtistPhotoUploadError(403, 'forbidden'));
    const blocked = await uploadArtistPhotoBatch(['a', 'b', 'c'], { prepare, upload: refused, assertSession });
    expect(refused).toHaveBeenCalledTimes(2);
    expect(blocked.failedUris).toEqual(['b', 'c']);
    expect(blocked.blocked?.status).toBe(403);
    expect(blocked.sessionChanged).toBe(false);
  });

  it('stops the batch, before preparing or sending anything else, once the account changes', async () => {
    const prepare = jest.fn(async (uri: string) => ({ uri, mimeType: 'image/jpeg' as const, fileName: 'f.jpg' }));
    const session = captureAuthSession('session');
    const upload = jest.fn(async (sent: { uri: string }) => {
      // Another account signs in while the first photo is on its way.
      if (sent.uri === 'a') setAuthToken('another-account');
      return photo(1);
    });
    const result = await uploadArtistPhotoBatch(['a', 'b', 'c'], {
      prepare,
      upload,
      assertSession: () => {
        if (session.signal.aborted) throw new AuthSessionChangedError();
      },
    });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(result.sessionChanged).toBe(true);
    expect(result.blocked).toBeNull();
    expect(result.uploaded.map((item) => item.appPhotoId)).toEqual([1]);
    expect(result.failedUris).toEqual(['b', 'c']);

    // Changing account while a photo is being prepared sends nothing at all.
    setAuthToken('session');
    const late = captureAuthSession('session');
    const never = jest.fn();
    const duringPrepare = await uploadArtistPhotoBatch(['a', 'b'], {
      prepare: async (uri) => {
        setAuthToken('another-account');
        return { uri, mimeType: 'image/jpeg' as const, fileName: 'f.jpg' };
      },
      upload: never,
      assertSession: () => {
        if (late.signal.aborted) throw new AuthSessionChangedError();
      },
    });
    expect(never).not.toHaveBeenCalled();
    expect(duringPrepare).toMatchObject({ sessionChanged: true, uploaded: [], failedUris: ['a', 'b'] });
  });

  it('posts one multipart file with the session and validates the answer', async () => {
    const fetchMock = jest.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => photo(5) })
      .mockResolvedValueOnce({ ok: false, status: 409, text: async () => 'Gallery is full' })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ appPhotoId: 5, appPublicUrl: 'javascript:alert(1)' }) });
    global.fetch = fetchMock as unknown as typeof fetch;
    const input = { uri: 'file:///cache/out.jpg', mimeType: 'image/jpeg', fileName: 'foto-1.jpg' };

    const session = captureAuthSession('session');

    await expect(ArtistPhotos.upload(input, session)).resolves.toEqual(photo(5));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/artists\/me\/photos$/);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ Authorization: 'Bearer session' });
    expect(init.signal).toBe(session.signal);
    await expect(ArtistPhotos.upload(input, session)).rejects.toMatchObject({ status: 409, message: 'Gallery is full' });
    await expect(ArtistPhotos.upload(input, session)).rejects.toBeInstanceOf(ArtistPhotoUploadError);
  });

  it('never sends a photo with a different account than the one that started the upload', async () => {
    const input = { uri: 'file:///cache/out.jpg', mimeType: 'image/jpeg', fileName: 'foto-1.jpg' };
    const session = captureAuthSession('session');

    // The account changes while the request is in flight: the answer is not trusted.
    const fetchMock = jest.fn(async () => {
      setAuthToken('another-account');
      return { ok: true, status: 200, json: async () => photo(5) };
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(ArtistPhotos.upload(input, session)).rejects.toBeInstanceOf(AuthSessionChangedError);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // With the other account now active, the old batch sends nothing more.
    await expect(ArtistPhotos.upload(input, session)).rejects.toBeInstanceOf(AuthSessionChangedError);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // A request cancelled by the account change reports the change, not a network failure.
    setAuthToken('session');
    const fresh = captureAuthSession('session');
    global.fetch = jest.fn(async () => {
      setAuthToken(null);
      throw new Error('Aborted');
    }) as unknown as typeof fetch;
    await expect(ArtistPhotos.upload(input, fresh)).rejects.toBeInstanceOf(AuthSessionChangedError);
  });

  it('sends a real file from the web build', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const append = jest.spyOn(FormData.prototype, 'append').mockImplementation(() => undefined);
    const picked = new Blob(['jpeg-bytes']);
    const fetchMock = jest.fn()
      .mockResolvedValueOnce({ blob: async () => picked })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => photo(6) });
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(ArtistPhotos.upload(
      { uri: 'blob:https://app.tdfrecords.net/1f0c', mimeType: 'image/jpeg', fileName: 'foto-1.jpg' },
      captureAuthSession('session'),
    )).resolves.toEqual(photo(6));
    expect(fetchMock.mock.calls[0][0]).toBe('blob:https://app.tdfrecords.net/1f0c');
    expect(append).toHaveBeenCalledTimes(1);
    const [field, file, fileName] = append.mock.calls[0] as unknown as [string, Blob, string];
    expect(field).toBe('file');
    expect(file).toBeInstanceOf(Blob);
    expect(file.type).toBe('image/jpeg');
    expect(fileName).toBe('foto-1.jpg');
  });

  it('asks before publishing shared photos, uploads them and clears the batch', async () => {
    const upload = jest.spyOn(ArtistPhotos, 'upload').mockImplementation(async () => photo(9));
    jest.spyOn(Image, 'getSize').mockImplementation((_uri, success) => success(800, 600));
    (manipulateAsync as jest.Mock).mockImplementation(async (uri: string) => ({ uri: `${uri}.jpg`, width: 800, height: 600 }));
    const handled = jest.fn();

    render(<ArtistProfilePhotos partyId="7" token="session" english={false} sharedBatch={{ batchId: BATCH, count: 2 }} onSharedBatchHandled={handled} />);
    expect(screen.getByText('2 foto(s) compartidas')).toBeTruthy();
    expect(upload).not.toHaveBeenCalled();

    fireEvent.press(screen.getByText('Agregar a mi perfil de artista'));
    await waitFor(() => expect(handled).toHaveBeenCalledTimes(1));
    expect(upload.mock.calls.map(([sent]) => sent.uri)).toEqual([
      `${CACHE}shared-photos/${BATCH}/0.jpg`,
      `${CACHE}shared-photos/${BATCH}/1.jpg`,
    ]);
    expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ['artist-profile-photos', '7'] });
    expect(screen.getByText('Listo: 2 foto(s) ya están en tu perfil de artista.')).toBeTruthy();
    // Every photo of the batch carries the session captured when the button was pressed.
    expect(new Set(upload.mock.calls.map(([, session]) => session)).size).toBe(1);
    expect(upload.mock.calls[0][1].authorization).toBe('Bearer session');
  });

  it('abandons the rest of a shared batch when another account signs in mid-upload', async () => {
    const upload = jest.spyOn(ArtistPhotos, 'upload').mockImplementation(async () => {
      setAuthToken('another-account');
      return photo(9);
    });
    jest.spyOn(Image, 'getSize').mockImplementation((_uri, success) => success(800, 600));
    (manipulateAsync as jest.Mock).mockImplementation(async (uri: string) => ({ uri, width: 800, height: 600 }));
    const handled = jest.fn();

    render(<ArtistProfilePhotos partyId="7" token="session" english={false} sharedBatch={{ batchId: BATCH, count: 3 }} onSharedBatchHandled={handled} />);
    fireEvent.press(screen.getByText('Agregar a mi perfil de artista'));
    await waitFor(() => expect(screen.queryByText(/Subiendo/)).toBeNull());
    expect(upload).toHaveBeenCalledTimes(1);
    expect(handled).not.toHaveBeenCalled();
    expect(mockInvalidate).not.toHaveBeenCalled();
    expect(screen.queryByText(/Listo/)).toBeNull();
    expect(screen.queryByText(/Reintentar/)).toBeNull();
  });

  it('does not start an upload for a session that is no longer the active one', async () => {
    const upload = jest.spyOn(ArtistPhotos, 'upload').mockImplementation(async () => photo(9));
    setAuthToken('another-account');
    render(<ArtistProfilePhotos partyId="7" token="session" english={false} sharedBatch={{ batchId: BATCH, count: 2 }} onSharedBatchHandled={jest.fn()} />);
    fireEvent.press(screen.getByText('Agregar a mi perfil de artista'));
    await waitFor(() => expect(screen.getByText('Tu sesión expiró. Inicia sesión y vuelve a intentarlo.')).toBeTruthy());
    expect(upload).not.toHaveBeenCalled();
  });

  it('keeps failed shared photos for a retry and stays hidden for accounts without a gallery', async () => {
    jest.spyOn(ArtistPhotos, 'upload')
      .mockResolvedValueOnce(photo(1))
      .mockRejectedValueOnce(new Error('offline'));
    jest.spyOn(Image, 'getSize').mockImplementation((_uri, success) => success(800, 600));
    (manipulateAsync as jest.Mock).mockImplementation(async (uri: string) => ({ uri, width: 800, height: 600 }));
    const handled = jest.fn();
    const view = render(<ArtistProfilePhotos partyId="7" token="session" english={false} sharedBatch={{ batchId: BATCH, count: 2 }} onSharedBatchHandled={handled} />);
    fireEvent.press(screen.getByText('Agregar a mi perfil de artista'));
    await waitFor(() => expect(screen.getByText('Reintentar 1 foto(s)')).toBeTruthy());
    expect(handled).not.toHaveBeenCalled();
    expect(screen.getByText('Se agregaron 1 de 2 fotos. 1 no se pudieron subir.')).toBeTruthy();
    view.unmount();

    mockPhotosQuery = { data: undefined, isError: true, isLoading: false };
    const hidden = render(<ArtistProfilePhotos partyId="7" token="session" english={false} sharedBatch={null} onSharedBatchHandled={handled} />);
    expect(hidden.toJSON()).toBeNull();
  });
});
