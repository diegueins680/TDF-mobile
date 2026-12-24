/**
 * Reads any QR the platform issues and says what it is: an event ticket, an
 * incentive voucher or a TDF link. Anything else is not acted on, and a link
 * to another site is never opened.
 */
import { mobileDeepLinkTarget, safeInternalRoute } from '../navigation/deepLinks';
import { extractVoucherCode, looksLikeVoucher } from './eventIncentiveScan';
import { extractTicketCode } from './ticketCheckInScan';

const TDF_WEB_HOSTS = new Set(['www.tdfrecords.net', 'tdfrecords.net']);
const MAX_QR_LENGTH = 2_048;

export type PlatformQr =
  | { kind: 'ticket'; code: string }
  | { kind: 'voucher'; code: string }
  /** A TDF event page, such as the entry QR printed for an event. */
  | { kind: 'event'; eventId: string }
  /** A TDF link the app has a screen for. */
  | { kind: 'route'; route: string }
  /** A TDF web page without a screen in the app. */
  | { kind: 'web'; url: string };

type UrlParts = { scheme: string; host: string; path: string };

// React Native's URL implementation is incomplete, so the URL is split by hand.
function urlParts(text: string): UrlParts | null {
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)/i.exec(text);
  if (!match) return null;
  return { scheme: match[1].toLowerCase(), host: match[2].toLowerCase(), path: match[3] ?? '' };
}

export function classifyPlatformQr(raw: string): PlatformQr | null {
  const text = raw.trim();
  if (!text || text.length > MAX_QR_LENGTH) return null;

  if (looksLikeVoucher(text)) {
    const code = extractVoucherCode(text);
    return code ? { kind: 'voucher', code } : null;
  }

  const url = urlParts(text);
  if (!url) {
    const code = extractTicketCode(text);
    return code ? { kind: 'ticket', code } : null;
  }

  if (url.scheme === 'tdf') {
    const route = mobileDeepLinkTarget(text, '/');
    return route ? { kind: 'route', route } : null;
  }
  if (url.scheme !== 'https' && url.scheme !== 'http') return null;

  // A link that carries a ticket code is a ticket, whoever hosts it.
  const ticketCode = extractTicketCode(text);
  if (ticketCode) return { kind: 'ticket', code: ticketCode };
  if (url.scheme !== 'https' || !TDF_WEB_HOSTS.has(url.host)) return null;

  const event = /^\/(?:social\/)?eventos\/([1-9][0-9]{0,15})\/?$/.exec(url.path);
  if (event) return { kind: 'event', eventId: event[1] };
  const route = mobileDeepLinkTarget(text, '/');
  if (route) return { kind: 'route', route };
  return { kind: 'web', url: text };
}

/** The value the scanner de-dupes and sends: the code itself, or the link as read. */
export function readPlatformQr(raw: string): string | null {
  const qr = classifyPlatformQr(raw);
  if (!qr) return null;
  return qr.kind === 'ticket' || qr.kind === 'voucher' ? qr.code : raw.trim();
}

export const eventDetailRoute = (eventId: string): string | null =>
  safeInternalRoute(`/eventDetail?eventId=${encodeURIComponent(eventId)}`);
