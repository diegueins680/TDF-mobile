const mockGet = jest.fn();
const mockPost = jest.fn();

jest.mock('../src/api/client', () => ({
  get: (...args: unknown[]) => mockGet(...args),
  post: (...args: unknown[]) => mockPost(...args),
}));

import { EventIncentive } from '../src/api/eventIncentive';
import { extractVoucherCode } from '../src/lib/eventIncentiveScan';

const CODE = 'TDFV-0123456789ABCDEF0123456789ABCDEF';

describe('event incentive API client', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('posts the trimmed voucher code to the event redeem route', async () => {
    mockPost.mockResolvedValue({ action: 'account', incentiveText: 'un trago gratis', holderName: 'Ana', redeemedAt: 'x' });
    const redemption = await EventIncentive.redeem('388', ` ${CODE}\n`);
    expect(mockPost).toHaveBeenCalledWith('/social-events/events/388/incentive/redeem', { code: CODE });
    expect(redemption.holderName).toBe('Ana');
  });

  it('refuses a blank code or an invalid event without a request', async () => {
    await expect(EventIncentive.redeem('388', '  ')).rejects.toThrow('Escribe el código del voucher.');
    await expect(EventIncentive.redeem('abc', CODE)).rejects.toThrow('Evento inválido.');
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('reads the public campaign, and null when the event has none', async () => {
    mockGet.mockResolvedValueOnce({ campaign: { incentiveText: 'un trago gratis', validFrom: 'a', validUntil: 'b', followName: 'Blue Records' } });
    await expect(EventIncentive.getCampaign('388')).resolves.toEqual({
      incentiveText: 'un trago gratis', validFrom: 'a', validUntil: 'b', followName: 'Blue Records',
    });
    expect(mockGet).toHaveBeenCalledWith('/public/events/388/incentive');
    mockGet.mockResolvedValueOnce({ campaign: null });
    await expect(EventIncentive.getCampaign('388')).resolves.toBeNull();
  });

  it('reads the counts and drops malformed rows', async () => {
    mockGet.mockResolvedValueOnce({ actions: [{ action: 'account', issued: 3, redeemed: 1 }, { issued: 9 }, { action: 'moment', issued: 'x' }] });
    await expect(EventIncentive.getSummary('388')).resolves.toEqual([
      { action: 'account', issued: 3, redeemed: 1 },
      { action: 'moment', issued: 0, redeemed: 0 },
    ]);
    expect(mockGet).toHaveBeenCalledWith('/social-events/events/388/incentive/summary');
  });
});

describe('extractVoucherCode', () => {
  it('accepts a voucher code in any case and nothing else', () => {
    expect(extractVoucherCode(` ${CODE.toLowerCase()} `)).toBe(CODE);
    expect(extractVoucherCode('TDF-0123456789ABCDEF0123456789ABCDEF')).toBeNull();
    expect(extractVoucherCode('TDFV-123')).toBeNull();
    expect(extractVoucherCode(`https://www.tdfrecords.net/?code=${CODE}`)).toBeNull();
    expect(extractVoucherCode('')).toBeNull();
  });
});
