import { Platform } from 'react-native';

import { API_BASE } from '../lib/api';
import { del, get, getAuthToken } from './client';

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
  upload: async (photo: { uri: string; mimeType: string; fileName: string }): Promise<ArtistProfilePhoto> => {
    const token = getAuthToken();
    if (!token) throw new ArtistPhotoUploadError(401, 'Inicia sesión para subir fotos.');
    const data = new FormData();
    data.append('file', {
      uri: Platform.OS === 'ios' ? photo.uri.replace('file://', '') : photo.uri,
      name: photo.fileName,
      type: photo.mimeType,
    } as unknown as Blob);

    const response = await fetch(`${API_BASE}/artists/me/photos`, {
      method: 'POST',
      headers: { Authorization: token },
      body: data,
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).trim();
      throw new ArtistPhotoUploadError(response.status, detail.slice(0, 200) || 'No se pudo subir la foto.');
    }
    const body: unknown = await response.json().catch(() => null);
    if (!isPhoto(body)) throw new ArtistPhotoUploadError(response.status, 'El servidor no confirmó la foto.');
    return body;
  },
};
