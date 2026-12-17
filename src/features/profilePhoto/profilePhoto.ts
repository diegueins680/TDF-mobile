// PROFILE-PHOTO-001: who is asked for a profile photo, how long "Ahora no"
// lasts, and how a picked photo is prepared for upload.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';

import type { FanProfile } from '../../types';

/** Same as the web: a photo of 512 px is sharp on every screen we use. */
export const PROFILE_PHOTO_EDGE = 512;
export const PROFILE_PHOTO_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const SNOOZE_KEY_PREFIX = 'tdf-mobile/profile-photo-prompt-snoozed:';

export function canSaveFanProfile(roles: readonly string[] | undefined): boolean {
  // The fan profile routes accept Fan and Customer sessions.
  return (roles ?? []).some((role) => {
    const normalized = role.trim().toLowerCase();
    return normalized === 'fan' || normalized === 'customer';
  });
}

/** Asks only when the profile belongs to this account and has no photo. */
export function needsProfilePhoto(profile: FanProfile | null | undefined, partyId: string | null): boolean {
  if (!profile || !partyId) return false;
  if (String(profile.fpArtistId) !== partyId) return false;
  return !(profile.fpAvatarUrl ?? '').trim();
}

const snoozeKey = (partyId: string) => `${SNOOZE_KEY_PREFIX}${partyId}`;

export async function isProfilePhotoSnoozed(partyId: string, now = Date.now()): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(snoozeKey(partyId));
    const until = raw ? Number(raw) : NaN;
    return Number.isFinite(until) && until > now;
  } catch {
    return false;
  }
}

export async function snoozeProfilePhoto(partyId: string, now = Date.now()): Promise<void> {
  try {
    await AsyncStorage.setItem(snoozeKey(partyId), String(now + PROFILE_PHOTO_SNOOZE_MS));
  } catch {
    // Without storage the prompt simply returns next time the app starts.
  }
}

/** The largest centred square, for pickers that ignore the 1:1 crop. */
export function centredSquare(width: number, height: number) {
  const side = Math.min(width, height);
  return {
    originX: Math.floor((width - side) / 2),
    originY: Math.floor((height - side) / 2),
    width: side,
    height: side,
  };
}

export type PickedPhoto = { uri: string; width: number; height: number };

/** Square, 512 px, JPEG: small enough to upload quickly on mobile data. */
export async function prepareProfilePhoto(photo: PickedPhoto): Promise<PickedPhoto> {
  const actions = [];
  if (photo.width > 0 && photo.height > 0 && photo.width !== photo.height) {
    actions.push({ crop: centredSquare(photo.width, photo.height) });
  }
  if (Math.min(photo.width, photo.height) !== PROFILE_PHOTO_EDGE) {
    actions.push({ resize: { width: PROFILE_PHOTO_EDGE, height: PROFILE_PHOTO_EDGE } });
  }
  const result = await manipulateAsync(photo.uri, actions, { compress: 0.85, format: SaveFormat.JPEG });
  return { uri: result.uri, width: result.width, height: result.height };
}
