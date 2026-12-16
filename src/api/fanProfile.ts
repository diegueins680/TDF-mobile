import { assertAuthSession, authSessionRequestConfig, captureAuthSession, get, put } from './client';
import type { FanProfile, FanProfileUpdate } from '../types';

const PATH = '/fans/me/profile';

export const FanProfiles = {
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
