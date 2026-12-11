import { get, post } from './client';
import type { FanArtist, FanArtistFollow } from '../types';

// Use the same catalog, persisted subscription and engagement evidence as web
// FanHub. Social-event artist IDs belong to a different resource namespace.
export const FanArtists = {
  list: (): Promise<FanArtist[]> => get('/fans/artists'),
  acceptsPayPhoneTips: async (partyId: string): Promise<boolean> => {
    const options = await get<{ artistId: number; payphone?: { available: boolean } }>(
      `/fans/artists/${encodeURIComponent(partyId)}/tip-options`,
    );
    return String(options?.artistId) === partyId && options.payphone?.available === true;
  },
  listFollows: (): Promise<FanArtistFollow[]> => get('/fans/me/follows'),
  follow: (artistPartyId: number): Promise<FanArtistFollow> => {
    if (!Number.isSafeInteger(artistPartyId) || artistPartyId <= 0) {
      return Promise.reject(new Error('No pudimos reconocer ese perfil.'));
    }
    return post(`/fans/me/follows/${artistPartyId}`, {});
  },
};
