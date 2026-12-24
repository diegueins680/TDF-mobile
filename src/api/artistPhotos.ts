import { Platform } from 'react-native';

import { API_BASE } from '../lib/api';
import { assertAuthSession, del, get, type AuthSessionBinding } from './client';

// Photo gallery of the signed-in artist's public profile (/artista/:slug on the web).
export type ArtistProfilePhoto = {
  appPhotoId: number;
  appArtistId: number;
  appPublicUrl: string;
  appCreatedAt: string;
};

export class ArtistPhotoUploadError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ArtistPhotoUploadError';
    this.status = status;
  }
}

const isPhoto = (value: unknown): value is ArtistProfilePhoto => {
  const photo = value as Partial<ArtistProfilePhoto> | null;
  return Boolean(photo) && typeof photo?.appPhotoId === 'number' && typeof photo.appPublicUrl === 'string'
    && /^https?:\/\//i.test(photo.appPublicUrl);
};

const photoList = (value: unknown): ArtistProfilePhoto[] => (Array.isArray(value) ? value.filter(isPhoto) : []);

export const ArtistPhotos = {
  listMine: async (): Promise<ArtistProfilePhoto[]> => photoList(await get<unknown>('/artists/me/photos')),

  listPublic: async (artistPartyId: string | number): Promise<ArtistProfilePhoto[]> =>
    photoList(await get<unknown>(`/fans/artists/${encodeURIComponent(String(artistPartyId))}/photos`)),

  remove: (photoId: number): Promise<void> => del<void>(`/artists/me/photos/${photoId}`),

  // The server keeps one copy per artist and file content, so retrying a
  // failed batch never duplicates photos that already arrived.
  // The request carries the account that started the batch (`session`), never
  // whichever account is signed in when it runs: signing out or switching
  // accounts cancels it instead of publishing into another artist's gallery.
  upload: async (
    photo: { uri: string; mimeType: string; fileName: string },
    session: AuthSessionBinding,
  ): Promise<ArtistProfilePhoto> => {
    assertAuthSession(session);
    const data = new FormData();
    if (Platform.OS === 'web') {
      // Browser FormData needs a real file; { uri, name, type } would be sent
      // as the text "[object Object]". The prepared photo is a blob: or data: URI.
      const blob = await (await fetch(photo.uri)).blob();
      assertAuthSession(session);
      data.append('file', new Blob([blob], { type: photo.mimeType }), photo.fileName);
    } else {
      data.append('file', {
        uri: Platform.OS === 'ios' ? photo.uri.replace('file://', '') : photo.uri,
        name: photo.fileName,
        type: photo.mimeType,
      } as unknown as Blob);
    }

    let response: Response;
    try {
      response = await fetch(`${API_BASE}/artists/me/photos`, {
        method: 'POST',
        headers: { Authorization: session.authorization },
        body: data,
        signal: session.signal,
      });
    } catch (error) {
      // A cancelled request after an account change is reported as that change.
      assertAuthSession(session);
      throw error;
    }
    assertAuthSession(session);
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).trim();
      throw new ArtistPhotoUploadError(response.status, detail.slice(0, 200) || 'No se pudo subir la foto.');
    }
    const body: unknown = await response.json().catch(() => null);
    if (!isPhoto(body)) throw new ArtistPhotoUploadError(response.status, 'El servidor no confirmó la foto.');
    return body;
  },
};
