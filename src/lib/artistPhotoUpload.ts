import { requireOptionalNativeModule } from 'expo';
import { Image } from 'react-native';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

import { ArtistPhotoUploadError, type ArtistProfilePhoto } from '../api/artistPhotos';
import { AuthSessionChangedError } from '../api/client';
import { SHARED_PHOTOS_FOLDER, type SharedPhotoBatch } from './sharedPhotoBatch';

export const MAX_ARTIST_PHOTO_EDGE = 2048;

export type PreparedArtistPhoto = { uri: string; mimeType: 'image/jpeg'; fileName: string };

const imageSize = (uri: string): Promise<{ width: number; height: number } | null> =>
  new Promise((resolve) => {
    Image.getSize(uri, (width, height) => resolve({ width, height }), () => resolve(null));
  });

export function artistPhotoResizeAction(
  size: { width: number; height: number } | null,
): { resize: { width?: number; height?: number } } | null {
  // Unknown dimensions: bound the width so a huge original is never uploaded as is.
  if (!size || size.width <= 0 || size.height <= 0) return { resize: { width: MAX_ARTIST_PHOTO_EDGE } };
  if (Math.max(size.width, size.height) <= MAX_ARTIST_PHOTO_EDGE) return null;
  return size.width >= size.height
    ? { resize: { width: MAX_ARTIST_PHOTO_EDGE } }
    : { resize: { height: MAX_ARTIST_PHOTO_EDGE } };
}

// The server accepts JPEG, PNG and WebP up to 10 MB. Phone photos are often
// HEIC or larger, so every photo is re-encoded as a bounded JPEG first.
export async function prepareArtistPhoto(uri: string, index: number): Promise<PreparedArtistPhoto> {
  const action = artistPhotoResizeAction(await imageSize(uri));
  const result = await manipulateAsync(uri, action ? [action] : [], {
    compress: 0.85,
    format: SaveFormat.JPEG,
  });
  return { uri: result.uri, mimeType: 'image/jpeg', fileName: `foto-${index + 1}.jpg` };
}

export function getAppCacheDirectory(): string | null {
  const directory = requireOptionalNativeModule<{ cacheDirectory?: string | null }>('FileSystem')?.cacheDirectory;
  if (typeof directory !== 'string' || !directory.startsWith('file:///')) return null;
  return directory.endsWith('/') ? directory : `${directory}/`;
}

export function sharedPhotoUris(batch: SharedPhotoBatch, cacheDirectory = getAppCacheDirectory()): string[] {
  if (!cacheDirectory) return [];
  return Array.from(
    { length: batch.count },
    (_unused, index) => `${cacheDirectory}${SHARED_PHOTOS_FOLDER}/${batch.batchId}/${index}`,
  );
}

export type ArtistPhotoBatchResult = {
  uploaded: ArtistProfilePhoto[];
  failedUris: string[];
  blocked: ArtistPhotoUploadError | null;
  // The account that started the batch is no longer the active one.
  sessionChanged: boolean;
};

// Uploads one photo at a time so a slow connection is not split nine ways and
// progress is exact. Sign-in, permission and gallery-full answers stop the
// batch: the remaining photos would get the same answer. The whole batch
// belongs to the account that started it: `assertSession` throws once that
// account is no longer the active one, and nothing more is prepared or sent.
export async function uploadArtistPhotoBatch(
  uris: string[],
  deps: {
    prepare: (uri: string, index: number) => Promise<PreparedArtistPhoto>;
    upload: (photo: PreparedArtistPhoto) => Promise<ArtistProfilePhoto>;
    assertSession: () => void;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<ArtistPhotoBatchResult> {
  const uploaded: ArtistProfilePhoto[] = [];
  const failedUris: string[] = [];
  for (let index = 0; index < uris.length; index += 1) {
    try {
      deps.assertSession();
      deps.onProgress?.(index, uris.length);
      const prepared = await deps.prepare(uris[index], index);
      deps.assertSession();
      uploaded.push(await deps.upload(prepared));
    } catch (error) {
      const remaining = [...failedUris, ...uris.slice(index)];
      if (error instanceof AuthSessionChangedError) {
        return { uploaded, failedUris: remaining, blocked: null, sessionChanged: true };
      }
      if (error instanceof ArtistPhotoUploadError && [401, 403, 409].includes(error.status)) {
        return { uploaded, failedUris: remaining, blocked: error, sessionChanged: false };
      }
      failedUris.push(uris[index]);
    }
  }
  deps.onProgress?.(uris.length, uris.length);
  return { uploaded, failedUris, blocked: null, sessionChanged: false };
}
