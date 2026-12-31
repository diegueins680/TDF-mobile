import { z } from 'zod';
import { get, put, captureAuthSession, authSessionRequestConfig } from './client';

const followRequestSchema = z.object({
  partyId: z.number().int().safe().positive(), displayName: z.string(),
  revision: z.number().int().safe().nonnegative(),
});
export type FollowRequest = z.infer<typeof followRequestSchema>;
// The privacy fields are absent from a server released before private profiles.
const accountSchema = z.object({
  discoverable: z.boolean(), personalized: z.boolean(), revision: z.number().int().nonnegative(),
  private: z.boolean().optional(), privateAllowed: z.boolean().optional(),
  followRequests: z.array(followRequestSchema).optional(),
});
export type DiscoveryAccount = z.infer<typeof accountSchema>;

export function discoveryAccountOptions(actor: string | null, token: string | null) {
  return {
    queryKey: ['social-v2', Number(actor), 'me'],
    enabled: Boolean(actor && token),
    retry: false as const,
    queryFn: async () => accountSchema.parse(await get('/social/v2/me',
      authSessionRequestConfig(captureAuthSession(token)))),
  };
}

export async function setDiscoveryVisibility(account: DiscoveryAccount, visible: boolean, token: string) {
  return accountSchema.parse(await put('/social/v2/preferences', {
    discoverable: visible, personalized: account.personalized, expectedRevision: account.revision,
  }, authSessionRequestConfig(captureAuthSession(token))));
}

// A private profile is followed only after its owner approves the request.
// Followers the profile already has stay.
export async function setProfilePrivacy(account: DiscoveryAccount, hidden: boolean, token: string) {
  return accountSchema.parse(await put('/social/v2/preferences', {
    discoverable: account.discoverable, personalized: account.personalized, private: hidden,
    expectedRevision: account.revision,
  }, authSessionRequestConfig(captureAuthSession(token))));
}
