import { AccountDeletionRequestError, requestAccountDeletion } from '../src/api/accountDeletion';
import { fetchCatalogBatch } from '../src/api/catalogs';
import { getAuthToken } from '../src/api/client';

jest.mock('../src/api/catalogs', () => ({ fetchCatalogBatch: jest.fn() }));
jest.mock('../src/api/client', () => ({ getAuthToken: jest.fn() }));
jest.mock('../src/lib/api', () => ({ API_BASE: 'https://api.example.test' }));

const item = (id: string, code: string) => ({ id, code, active: true, workflowState: 'published', deprecatedAt: null });
const catalogs = {
  batch: {
    catalogs: [
      { catalog: { code: 'feedback-categories' }, items: [item('cat-1', 'permissions')] },
      { catalog: { code: 'feedback-severities' }, items: [item('sev-1', 'p4')] },
    ],
  },
};
const fetchMock = jest.fn();

beforeEach(() => {
  jest.mocked(getAuthToken).mockReturnValue('Bearer session-token');
  jest.mocked(fetchCatalogBatch).mockResolvedValue(catalogs as never);
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

const rejection = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
};

describe('requestAccountDeletion', () => {
  it('sends an authenticated request for the signed-in account and returns the server receipt', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ adrRequestId: ' req-9 ', adrCreatedBy: 7 }) });

    await expect(requestAccountDeletion({ partyId: '7', locale: 'es-EC' })).resolves.toEqual({ requestId: 'req-9' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.example.test/feedback/account-deletion?accountId=7');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ Authorization: 'Bearer session-token', 'X-Requested-With': 'TDF-Account-Deletion' });
    // No email or other personal data travels in the URL.
    expect(url).not.toMatch(/@|email|name/i);
  });

  it('refuses to send anything without a session or a valid account id', async () => {
    jest.mocked(getAuthToken).mockReturnValue(null as never);
    const noSession = await rejection(requestAccountDeletion({ partyId: '7', locale: 'es' }));
    expect(noSession).toBeInstanceOf(AccountDeletionRequestError);
    expect((noSession as AccountDeletionRequestError).reason).toBe('session');

    jest.mocked(getAuthToken).mockReturnValue('Bearer session-token');
    const noAccount = await rejection(requestAccountDeletion({ partyId: null, locale: 'es' }));
    expect((noAccount as AccountDeletionRequestError).reason).toBe('session');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not report success when the receipt belongs to another account', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ adrRequestId: 'req-9', adrCreatedBy: 8 }) });
    const error = await rejection(requestAccountDeletion({ partyId: 7, locale: 'es' }));
    expect((error as AccountDeletionRequestError).reason).toBe('failed');
  });

  it('distinguishes an expired session, an unavailable intake and a failed request', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
    expect(((await rejection(requestAccountDeletion({ partyId: 7, locale: 'es' }))) as AccountDeletionRequestError).reason).toBe('session');

    fetchMock.mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
    expect(((await rejection(requestAccountDeletion({ partyId: 7, locale: 'es' }))) as AccountDeletionRequestError).reason).toBe('failed');

    jest.mocked(fetchCatalogBatch).mockResolvedValue({ batch: { catalogs: [] } } as never);
    expect(((await rejection(requestAccountDeletion({ partyId: 7, locale: 'es' }))) as AccountDeletionRequestError).reason).toBe('unavailable');
  });
});
