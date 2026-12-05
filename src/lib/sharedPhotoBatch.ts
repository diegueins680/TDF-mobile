// Photos shared to the app from another Android app. The native activity
// (android/.../SharedPhotoIntake.kt) copies them into
// <cache>/shared-photos/<batch>/<index> and opens tdf://share-photos/<batch>?count=<n>.
// Only the batch id and count travel through the link; paths are rebuilt here
// so a forged link cannot name any other file.

export const MAX_SHARED_PHOTOS = 30;
export const SHARED_PHOTOS_FOLDER = 'shared-photos';

const BATCH_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type SharedPhotoBatch = { batchId: string; count: number };

const single = (value: string | string[] | null | undefined): string | null =>
  (Array.isArray(value) ? value[0] : value) ?? null;

export function parseSharedPhotoBatch(
  batchId: string | string[] | null | undefined,
  count: string | string[] | null | undefined,
): SharedPhotoBatch | null {
  const id = single(batchId);
  const rawCount = single(count);
  if (!id || !BATCH_ID.test(id) || !rawCount || !/^[1-9]\d?$/.test(rawCount)) return null;
  const parsedCount = Number(rawCount);
  return parsedCount <= MAX_SHARED_PHOTOS ? { batchId: id, count: parsedCount } : null;
}

export function sharedPhotoBatchRoute(batch: SharedPhotoBatch): string {
  return `/userProfile?sharedPhotoBatch=${batch.batchId}&sharedPhotoCount=${batch.count}`;
}
