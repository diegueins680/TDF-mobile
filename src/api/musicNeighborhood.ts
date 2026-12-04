import { z } from 'zod';
import { get, put, captureAuthSession, authSessionRequestConfig } from './client';

const accountSchema = z.object({
  discoverable: z.boolean(), personalized: z.boolean(), revision: z.number().int().nonnegative(),
});
export type DiscoveryAccount = z.infer<typeof accountSchema>;

export function discoveryAccountOptions(actor: string | null, token: string | null) {
  return {
    queryKey: ['social-v2', actor, 'neighborhood-account'],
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
