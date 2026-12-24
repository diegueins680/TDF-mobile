import { get, post } from './client';
import type { ID } from '../types';

/**
 * An event's incentive vouchers, as the event's team needs them on the phone:
 * the offer, the redemption of one voucher and the counts. Guests earn and
 * show their vouchers on the web event page.
 */
export interface IncentiveCampaign {
  incentiveText: string;
  validFrom: string;
  validUntil: string;
  followName?: string | null;
}

export interface IncentiveRedemption {
  action: string;
  incentiveText: string;
  holderName: string;
  redeemedAt: string;
}

export interface IncentiveSummaryRow {
  action: string;
  issued: number;
  redeemed: number;
}

const eventIdParam = (eventId: ID | null | undefined): string | null => {
  const text = String(eventId ?? '').trim();
  return /^[1-9][0-9]*$/.test(text) ? text : null;
};

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

export const EventIncentive = {
  /** The event's offer, or null when the event has no voucher campaign. */
  getCampaign: async (eventId: ID): Promise<IncentiveCampaign | null> => {
    const id = eventIdParam(eventId);
    if (!id) return null;
    const dto = await get<{ campaign?: Partial<IncentiveCampaign> | null }>(`/public/events/${id}/incentive`);
    const campaign = dto?.campaign;
    if (!campaign || typeof campaign.incentiveText !== 'string') return null;
    return {
      incentiveText: campaign.incentiveText,
      validFrom: String(campaign.validFrom ?? ''),
      validUntil: String(campaign.validUntil ?? ''),
      followName: typeof campaign.followName === 'string' ? campaign.followName : null,
    };
  },

  /**
   * Redeems one voucher by its code. Online only: the server decides whether
   * the voucher is valid, already used or outside its hours.
   */
  redeem: async (eventId: ID, voucherCode: string): Promise<IncentiveRedemption> => {
    const id = eventIdParam(eventId);
    if (!id) throw new Error('Evento inválido.');
    const code = voucherCode.trim();
    if (!code) throw new Error('Escribe el código del voucher.');
    return post<IncentiveRedemption>(`/social-events/events/${id}/incentive/redeem`, { code });
  },

  /** Vouchers issued and redeemed for each action. */
  getSummary: async (eventId: ID): Promise<IncentiveSummaryRow[]> => {
    const id = eventIdParam(eventId);
    if (!id) return [];
    const dto = await get<{ actions?: Partial<IncentiveSummaryRow>[] | null }>(
      `/social-events/events/${id}/incentive/summary`,
    );
    return (Array.isArray(dto?.actions) ? dto.actions : [])
      .filter((row) => typeof row?.action === 'string')
      .map((row) => ({ action: String(row.action), issued: count(row.issued), redeemed: count(row.redeemed) }));
  },
};
