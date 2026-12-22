import { Platform } from 'react-native';

import { assertAuthSession, authSessionRequestConfig, captureAuthSession, get, post, put } from './client';
import type { FanProfile, FanProfileUpdate } from '../types';

const PATH = '/fans/me/profile';
const AVATAR_PATH = '/fans/me/profile/avatar';

export const FanProfiles = {
  /** The signed-in account's fan profile, bound to that account. */
  get: async (token: string): Promise<FanProfile> => {
    const session = captureAuthSession(token);
    const profile = await get<FanProfile>(PATH, authSessionRequestConfig(session));
    assertAuthSession(session);
    return profile;
  },

  /**
   * PROFILE-PHOTO-001: upload an already cropped square JPEG as the profile
   * photo. The server stores it as a file and returns the updated profile.
   */
  uploadAvatar: async (token: string, photoUri: string): Promise<FanProfile> => {
    const session = captureAuthSession(token);
    const config = authSessionRequestConfig(session);
    const form = new FormData();
    if (Platform.OS === 'web') {
      // Browser FormData needs a real file; the picker returns a blob: or data: URI.
      const blob = await (await fetch(photoUri)).blob();
      form.append('file', new Blob([blob], { type: 'image/jpeg' }), 'profile-photo.jpg');
    } else {
      form.append('file', {
        uri: Platform.OS === 'ios' ? photoUri.replace('file://', '') : photoUri,
        name: 'profile-photo.jpg',
        type: 'image/jpeg',
      } as unknown as Blob);
    }
    const saved = await post<FanProfile>(AVATAR_PATH, form, {
      ...config,
      headers: { ...config.headers, 'Content-Type': 'multipart/form-data' },
    });
    assertAuthSession(session);
    return saved;
  },

  /**
   * Save only the public name. The PUT replaces the whole profile, so everything
   * the person already saved is sent back, and both requests are bound to the
   * account that asked: switching accounts cancels them.
   */
  saveDisplayName: async (token: string, displayName: string): Promise<FanProfile> => {
    const session = captureAuthSession(token);
    const config = authSessionRequestConfig(session);
    const current = await get<FanProfile>(PATH, config);
    assertAuthSession(session);
    const update: FanProfileUpdate = {
      fpuDisplayName: displayName,
      fpuAvatarUrl: current.fpAvatarUrl ?? null,
      fpuFavoriteGenreIds: current.fpFavoriteGenreIds ?? [],
      fpuBio: current.fpBio ?? null,
      fpuCity: current.fpCity ?? null,
    };
    const saved = await put<FanProfile>(PATH, update, config);
    assertAuthSession(session);
    return saved;
  },
};
