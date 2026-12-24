/**
 * Door check-in helpers shared by the camera scanner and the typed-code field.
 * Mirrors the web scanner (tdf-hq-ui `ticketCheckInScan.ts`): same code
 * extraction, same sliding de-dupe gate and the same Spanish outcome copy.
 *
 * Ticket QR codes encode the bare ticket code (`TDF-` + 32 hex digits for
 * current tickets; older tickets may carry other codes). The admission API
 * looks codes up exactly, so a bare value is only trimmed. A URL is accepted
 * too, in case a QR ever links to a ticket: the code comes from a known query
 * parameter or a `TDF-` path segment.
 */
const CODE_PARAMS = ['ticketCode', 'ticket_code', 'code', 'codigo', 'ticket'];
const MAX_CODE_LENGTH = 200;

function readQueryParam(query: string, name: string): string | null {
  for (const pair of query.split('&')) {
    const separator = pair.indexOf('=');
    const key = separator >= 0 ? pair.slice(0, separator) : pair;
    if (key !== name) continue;
    const rawValue = separator >= 0 ? pair.slice(separator + 1) : '';
    try {
      return decodeURIComponent(rawValue.replace(/\+/g, ' '));
    } catch {
      return null;
    }
  }
  return null;
}

export function extractTicketCode(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const urlMatch = /^https?:\/\/[^/?#]*([^?#]*)(?:\?([^#]*))?/i.exec(text);
  if (!urlMatch) {
    return text.length <= MAX_CODE_LENGTH && !/\s/.test(text) ? text : null;
  }
  // React Native's URL implementation is incomplete, so the URL is split by hand.
  const path = urlMatch[1] ?? '';
  const query = urlMatch[2] ?? '';
  for (const name of CODE_PARAMS) {
    const value = readQueryParam(query, name)?.trim();
    if (value) return value.length <= MAX_CODE_LENGTH ? value : null;
  }
  const segments = path.split('/').filter(Boolean).reverse();
  for (const segment of segments) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      continue;
    }
    if (/^TDF-[A-Za-z0-9-]+$/.test(decoded) && decoded.length <= MAX_CODE_LENGTH) return decoded;
  }
  return null;
}

export const RECENT_CODE_WINDOW_MS = 4000;

/**
 * Remembers recently seen codes so a QR held in front of the camera is sent
 * once. The window slides: every sighting restarts it, so a code stays
 * suppressed until it has been out of frame for the whole window.
 */
export function createRecentCodeGate(windowMs = RECENT_CODE_WINDOW_MS) {
  const seen = new Map<string, number>();
  const prune = (now: number) => {
    for (const [key, at] of seen) {
      if (now - at >= windowMs) seen.delete(key);
    }
  };
  return {
    /** True when the code should be sent now; always records the sighting. */
    admit(code: string, now: number): boolean {
      prune(now);
      const known = seen.has(code);
      seen.set(code, now);
      return !known;
    },
    /**
     * A sighting while a request is in flight: keeps an already-known code
     * suppressed, but does not mark a new code as seen, so the next ticket
     * shown during a slow request is sent as soon as the scanner is free.
     */
    refresh(code: string, now: number): void {
      prune(now);
      if (seen.has(code)) seen.set(code, now);
    },
    /** Restart a code's window without admitting it, e.g. when its check-in request finishes. */
    touch(code: string, now: number): void {
      seen.set(code, now);
    },
  };
}

export type ScanOutcomeSeverity = 'info' | 'success' | 'warning' | 'error';

export interface ScanOutcome {
  severity: ScanOutcomeSeverity;
  title: string;
  detail?: string;
}

/** Shown while a newly scanned code is being checked, so an earlier result is never mistaken for it. */
export function pendingOutcome(code: string): ScanOutcome {
  return { severity: 'info', title: 'Verificando entrada…', detail: code };
}

export function acceptedOutcome(code: string, holderName?: string | null): ScanOutcome {
  const holder = holderName?.trim();
  return { severity: 'success', title: 'Entrada válida: ingreso registrado', detail: holder ? `${holder} · ${code}` : code };
}

export function notATicketOutcome(): ScanOutcome {
  return { severity: 'error', title: 'Este QR no es una entrada', detail: 'Escanea el QR de la entrada o escribe el código.' };
}

/**
 * A failed connection cannot tell whether the server recorded the check-in
 * (the response may have been lost on the way back), so the copy says the
 * admission is not confirmed and explains how a later "ya fue usada" reads.
 */
export const OFFLINE_TITLE = 'Sin conexión: ingreso no confirmado';
const UNCONFIRMED_HINT = 'No dejes pasar todavía. Revisa la conexión y vuelve a escanear: si aparece «Esta entrada ya fue usada», el ingreso quedó registrado en este intento.';

type ErrorShape = {
  message?: unknown;
  code?: unknown;
  status?: unknown;
  isAxiosError?: unknown;
  response?: { status?: unknown; data?: unknown } | null;
};

export function scanErrorStatus(err: unknown): number {
  return errorStatus((err && typeof err === 'object' ? err : null) as ErrorShape | null);
}

/** The server's text and the client message of a failed request, for matching refusal codes. */
export function scanErrorText(err: unknown): string {
  return errorText((err && typeof err === 'object' ? err : null) as ErrorShape | null);
}

function errorStatus(err: ErrorShape | null): number {
  const status = err?.response?.status ?? err?.status;
  return typeof status === 'number' ? status : 0;
}

/** The server's own text (servant error bodies are plain text) plus the client message. */
function errorText(err: ErrorShape | null): string {
  const data = err?.response?.data;
  const serverText = typeof data === 'string'
    ? data
    : data && typeof data === 'object' && typeof (data as { message?: unknown }).message === 'string'
      ? (data as { message: string }).message
      : '';
  const message = typeof err?.message === 'string' ? err.message : '';
  return `${serverText} ${message}`;
}

/** No response at all, or the request timed out: the result of the attempt is unknown. */
export function isConnectionFailure(err: unknown): boolean {
  const shape = (err && typeof err === 'object' ? err : null) as ErrorShape | null;
  if (!shape) return false;
  if (shape.code === 'ECONNABORTED' || shape.code === 'ETIMEDOUT' || shape.code === 'ERR_NETWORK') return true;
  return shape.isAxiosError === true && !shape.response;
}

/**
 * @param afterUnconfirmed the previous attempt for this code ended without a
 *   server answer, so an "already checked in" reply most likely means that
 *   attempt admitted the ticket.
 */
export function rejectedOutcome(code: string, err: unknown, afterUnconfirmed = false): ScanOutcome {
  const shape = (err && typeof err === 'object' ? err : null) as ErrorShape | null;
  if (shape?.code === 'ECONNABORTED' || shape?.code === 'ETIMEDOUT') {
    // The request may have reached the server; say so instead of guessing.
    return {
      severity: 'error',
      title: 'Sin respuesta del servidor: ingreso no confirmado',
      detail: `${UNCONFIRMED_HINT} ${code}`,
    };
  }
  if (isConnectionFailure(err)) {
    return {
      severity: 'error',
      title: OFFLINE_TITLE,
      detail: `El control de entradas necesita internet. ${UNCONFIRMED_HINT} ${code}`,
    };
  }
  const status = errorStatus(shape);
  const text = errorText(shape);
  if (status === 403) {
    return {
      severity: 'error',
      title: 'Sin permiso para controlar este evento',
      detail: 'Solo el organizador y los administradores del evento pueden registrar ingresos.',
    };
  }
  if (status === 409 && /already checked in/i.test(text)) {
    if (afterUnconfirmed) {
      return {
        severity: 'warning',
        title: 'Esta entrada ya fue usada',
        detail: `Quedó registrada en el intento anterior, cuando se perdió la conexión: puede pasar. ${code}`,
      };
    }
    return { severity: 'warning', title: 'Esta entrada ya fue usada', detail: code };
  }
  if (status === 404) {
    return { severity: 'error', title: 'Entrada no válida para este evento', detail: code };
  }
  if (status === 409) {
    const reason = /payment is not confirmed/i.test(text)
      ? 'El pago no está confirmado.'
      : /cancelled/i.test(text)
        ? 'La entrada fue anulada.'
        : /refunded/i.test(text)
          ? 'La entrada fue reembolsada.'
          : 'La entrada no permite el ingreso.';
    return { severity: 'error', title: 'Entrada no válida', detail: `${reason} ${code}` };
  }
  if (status === 401) {
    return { severity: 'error', title: 'Tu sesión terminó', detail: 'Vuelve a iniciar sesión para seguir controlando entradas.' };
  }
  const message = typeof shape?.message === 'string' ? shape.message.trim() : '';
  return {
    severity: 'error',
    title: 'No se pudo registrar el ingreso',
    detail: message ? `${message} Intenta de nuevo o escribe el código.` : 'Intenta de nuevo o escribe el código.',
  };
}
