/**
 * Voucher redemption helpers for the event team's scanner. Mirrors the web
 * redemption desk (tdf-hq-ui `eventIncentive.logic.ts`): the same refusal
 * codes and the same Spanish copy.
 *
 * A voucher QR encodes the bare code: `TDFV-` and 32 hexadecimal digits.
 */
import {
  isConnectionFailure,
  scanErrorStatus,
  scanErrorText,
  type ScanOutcome,
} from './ticketCheckInScan';

const VOUCHER_CODE = /^TDFV-[0-9A-F]{32}$/;

/** True for anything that claims to be a voucher, well formed or not. */
export const looksLikeVoucher = (raw: string): boolean => /^TDFV-/i.test(raw.trim());

/** The voucher code in a scanned or typed value, in the form the server stores. */
export function extractVoucherCode(raw: string): string | null {
  const text = raw.trim().toUpperCase();
  return VOUCHER_CODE.test(text) ? text : null;
}

export function voucherPendingOutcome(code: string): ScanOutcome {
  return { severity: 'info', title: 'Verificando voucher…', detail: code };
}

export function incentiveActionLabel(action: string, followName?: string | null): string {
  if (action === 'account') return 'Crear cuenta';
  if (action === 'follow') {
    const name = followName?.trim();
    return name ? `Seguir a ${name}` : 'Seguir al organizador';
  }
  if (action === 'moment') return 'Compartir un momento';
  return action;
}

const refusalCode = (err: unknown): string | null =>
  /(incentive_[a-z_]+):/.exec(scanErrorText(err))?.[1] ?? null;

const UNCONFIRMED_HINT =
  'No entregues todavía. Revisa la conexión y vuelve a escanear: si aparece «Este voucher ya fue canjeado», el canje quedó registrado en este intento.';

export function voucherAcceptedOutcome(code: string, holderName?: string | null, incentiveText?: string | null): ScanOutcome {
  const holder = holderName?.trim();
  const what = incentiveText?.trim();
  return {
    severity: 'success',
    title: what ? `Voucher válido: entrega ${what}` : 'Voucher válido: canje registrado',
    detail: holder ? `${holder} · ${code}` : code,
  };
}

/**
 * @param afterUnconfirmed the previous attempt for this code got no server
 *   answer, so "already redeemed" most likely means that attempt redeemed it.
 */
export function voucherRejectedOutcome(code: string, err: unknown, afterUnconfirmed = false): ScanOutcome {
  if (isConnectionFailure(err)) {
    return {
      severity: 'error',
      title: 'Sin conexión: canje no confirmado',
      detail: `El canje de vouchers necesita internet. ${UNCONFIRMED_HINT} ${code}`,
    };
  }
  switch (refusalCode(err)) {
    case 'incentive_voucher_used':
      return afterUnconfirmed
        ? {
            severity: 'warning',
            title: 'Este voucher ya fue canjeado',
            detail: `Quedó registrado en el intento anterior, cuando se perdió la conexión: puedes entregarlo. ${code}`,
          }
        : { severity: 'warning', title: 'Este voucher ya fue canjeado', detail: code };
    case 'incentive_voucher_expired':
      return { severity: 'error', title: 'Voucher vencido', detail: code };
    case 'incentive_voucher_early':
      return { severity: 'error', title: 'El voucher todavía no es válido', detail: code };
    case 'incentive_voucher_unknown':
      return { severity: 'error', title: 'Voucher no válido para este evento', detail: code };
    default:
  }
  const status = scanErrorStatus(err);
  if (status === 403) {
    return {
      severity: 'error',
      title: 'Sin permiso para canjear en este evento',
      detail: 'Solo el organizador y los administradores del evento pueden canjear vouchers.',
    };
  }
  if (status === 401) {
    return { severity: 'error', title: 'Tu sesión terminó', detail: 'Vuelve a iniciar sesión para seguir canjeando vouchers.' };
  }
  return { severity: 'error', title: 'No se pudo canjear el voucher', detail: 'Intenta de nuevo o escribe el código.' };
}
