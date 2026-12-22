import { fetchCatalogBatch } from './catalogs';
import { getAuthToken } from './client';
import type { components } from './generated/types';
import { API_BASE } from '../lib/api';

type AccountDeletionReceipt = components['schemas']['AccountDeletionReceipt'];

/**
 * Public build-time rollout control, not an authorization boundary. It mirrors
 * the web form's switch: in-app intake stays off until operators confirm the
 * deletion queue is staffed, and the profile keeps linking to the public page.
 */
export const isInAppAccountDeletionEnabled = (): boolean =>
  process.env.EXPO_PUBLIC_ACCOUNT_DELETION_IN_APP_ENABLED === 'true';

export class AccountDeletionRequestError extends Error {
  constructor(public readonly reason: 'session' | 'unavailable' | 'failed') {
    super(`account_deletion_${reason}`);
  }
}

const REQUEST_TIMEOUT_MS = 30_000;

const publishedId = (
  batch: Awaited<ReturnType<typeof fetchCatalogBatch>>['batch'],
  catalogCode: string,
  codes: readonly string[],
): string | undefined => {
  const items = batch?.catalogs.find((page) => page.catalog.code === catalogCode)?.items;
  return codes
    .map((code) => items?.find((item) => (
      item.code === code && item.active && item.workflowState === 'published' && !item.deprecatedAt
    ))?.id)
    .find(Boolean);
};

/**
 * Initiates manual fulfilment through POST /feedback/account-deletion with the
 * same contract as the web form. It never claims that data was already erased:
 * the server only records an authenticated request for operators.
 */
export async function requestAccountDeletion(input: {
  partyId: string | number | null | undefined;
  locale: string;
}): Promise<{ requestId: string }> {
  const accountId = Number(input.partyId);
  const token = getAuthToken();
  if (!token || !Number.isSafeInteger(accountId) || accountId <= 0) {
    throw new AccountDeletionRequestError('session');
  }
  const locale = input.locale.startsWith('en') ? 'en' : 'es';

  let categoryId: string | undefined;
  let severityId: string | undefined;
  try {
    const { batch } = await fetchCatalogBatch(['feedback-categories', 'feedback-severities'], locale);
    categoryId = publishedId(batch, 'feedback-categories', ['permissions', 'question', 'suggestion', 'idea']);
    severityId = publishedId(batch, 'feedback-severities', ['p4', 'p3']);
  } catch {
    throw new AccountDeletionRequestError('unavailable');
  }
  if (!categoryId || !severityId) throw new AccountDeletionRequestError('unavailable');

  const form = new FormData();
  form.append('title', 'TDF — Account deletion request');
  form.append('description', [
    'account_deletion_request',
    `requested_account_party_id: ${accountId}`,
    `locale: ${locale}`,
    'source: mobile',
    'The account holder explicitly requests deletion of the entire account and associated personal data, including user-generated content, except records legally required to be retained.',
    'Manual fulfilment requested; this submission does not claim completed deletion.',
    'OPERATOR: verify the server-recorded feedbackCreatedBy matches requested_account_party_id before any action. An anonymous or mismatched record does not authorize deletion. Confirm completion through the verified account contact.',
  ].join('\n'));
  form.append('categoryId', categoryId);
  form.append('severityId', severityId);
  form.append('consent', 'true');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/feedback/account-deletion?accountId=${accountId}`, {
      method: 'POST',
      headers: { Authorization: token, 'X-Requested-With': 'TDF-Account-Deletion' },
      body: form,
      signal: controller.signal,
    });
  } catch {
    throw new AccountDeletionRequestError('failed');
  } finally {
    clearTimeout(timeout);
  }
  if (response.status === 401 || response.status === 403) throw new AccountDeletionRequestError('session');
  if (!response.ok) throw new AccountDeletionRequestError('failed');

  let receipt: Partial<AccountDeletionReceipt> | null = null;
  try {
    receipt = await response.json() as Partial<AccountDeletionReceipt> | null;
  } catch {
    receipt = null;
  }
  // Only a receipt bound to this account confirms an authenticated request.
  if (
    !receipt
    || receipt.adrCreatedBy !== accountId
    || typeof receipt.adrRequestId !== 'string'
    || !receipt.adrRequestId.trim()
  ) {
    throw new AccountDeletionRequestError('failed');
  }
  return { requestId: receipt.adrRequestId.trim() };
}
