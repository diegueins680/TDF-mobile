import { assertAuthSession, authSessionRequestConfig, captureAuthSession, http } from './client';
import type { operations } from './generated/types';

type Claim = operations['claimCommunityReferral']['requestBody']['content']['application/json'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function issueCommunityReferral(token: string): Promise<string> {
  const binding = captureAuthSession(token);
  const response = await http.post<unknown>('/community-referrals/code', undefined, authSessionRequestConfig(binding));
  assertAuthSession(binding);
  if (response.status !== 200 || typeof response.data !== 'string' || !uuid.test(response.data)) {
    throw new Error('No pudimos obtener el código.');
  }
  return response.data;
}

export async function claimCommunityReferral(token: string, claim: Claim): Promise<void> {
  if (!claim.consentToAttribution || !uuid.test(claim.referralToken)) {
    throw new Error('Revisa el código y el consentimiento.');
  }
  const binding = captureAuthSession(token);
  const response = await http.post('/community-referrals/claim', claim, authSessionRequestConfig(binding));
  assertAuthSession(binding);
  if (response.status !== 204) throw new Error('El servidor no confirmó el referido.');
}
