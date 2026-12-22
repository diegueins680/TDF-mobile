import {
  acceptedOutcome,
  createRecentCodeGate,
  extractTicketCode,
  isConnectionFailure,
  notATicketOutcome,
  OFFLINE_TITLE,
  pendingOutcome,
  rejectedOutcome,
} from '../src/lib/ticketCheckInScan';

const CODE = 'TDF-0123456789ABCDEF0123456789ABCDEF';

const apiError = (status: number, body: string) =>
  Object.assign(new Error(body), { isAxiosError: true, response: { status, data: body } });

const networkError = () =>
  Object.assign(new Error('No pudimos conectar. Comprueba tu internet e inténtalo otra vez.'), {
    isAxiosError: true,
    code: 'ERR_NETWORK',
    response: undefined,
  });

describe('extractTicketCode', () => {
  it('trims a bare code and keeps it exactly as encoded', () => {
    expect(extractTicketCode(`  ${CODE}\n`)).toBe(CODE);
    expect(extractTicketCode('legacy-ticket-42')).toBe('legacy-ticket-42');
    expect(extractTicketCode('abcDEF123')).toBe('abcDEF123');
  });

  it('rejects empty, spaced and oversized values', () => {
    expect(extractTicketCode('   ')).toBeNull();
    expect(extractTicketCode('not a ticket')).toBeNull();
    expect(extractTicketCode('X'.repeat(201))).toBeNull();
    expect(extractTicketCode('X'.repeat(200))).toBe('X'.repeat(200));
  });

  it('reads a code from a ticket URL query parameter or a TDF- path segment', () => {
    expect(extractTicketCode(`https://tdfrecords.net/check-in?ticketCode=${CODE}`)).toBe(CODE);
    expect(extractTicketCode(`https://tdfrecords.net/x?foo=1&code=${encodeURIComponent(' abc ')}`)).toBe('abc');
    expect(extractTicketCode(`https://tdfrecords.net/tickets/${CODE}/`)).toBe(CODE);
    expect(extractTicketCode(`HTTPS://tdfrecords.net/tickets/${CODE}#qr`)).toBe(CODE);
  });

  it('treats an unrelated URL as not a ticket', () => {
    expect(extractTicketCode('https://example.com/menu')).toBeNull();
    expect(extractTicketCode('https://example.com/a?b=c')).toBeNull();
  });
});

describe('createRecentCodeGate (sliding window)', () => {
  it('admits a code once while it stays in view, however long it is held', () => {
    const gate = createRecentCodeGate(4000);
    expect(gate.admit(CODE, 0)).toBe(true);
    // Sightings every 500 ms for a minute: the window keeps sliding.
    for (let t = 500; t <= 60_000; t += 500) {
      expect(gate.admit(CODE, t)).toBe(false);
    }
    // Out of frame for the whole window: the same QR may be sent again.
    expect(gate.admit(CODE, 64_000)).toBe(true);
  });

  it('admits a different ticket immediately', () => {
    const gate = createRecentCodeGate(4000);
    expect(gate.admit('A', 0)).toBe(true);
    expect(gate.admit('B', 10)).toBe(true);
    expect(gate.admit('A', 20)).toBe(false);
  });

  it('restarts the window when a slow request finishes, so a held QR is not re-sent', () => {
    const gate = createRecentCodeGate(4000);
    expect(gate.admit(CODE, 0)).toBe(true);
    // The request takes 10 s; sightings while busy only refresh known codes.
    gate.refresh(CODE, 9000);
    gate.touch(CODE, 10_000);
    expect(gate.admit(CODE, 10_200)).toBe(false);
    expect(gate.admit(CODE, 13_000)).toBe(false);
    expect(gate.admit(CODE, 17_500)).toBe(true);
  });

  it('touch alone keeps a code suppressed even with no sightings during a slow request', () => {
    const gate = createRecentCodeGate(4000);
    expect(gate.admit(CODE, 0)).toBe(true);
    gate.touch(CODE, 12_000);
    expect(gate.admit(CODE, 12_100)).toBe(false);
  });

  it('does not mark a new code as seen while a request is in flight', () => {
    const gate = createRecentCodeGate(4000);
    expect(gate.admit('A', 0)).toBe(true);
    gate.refresh('B', 100);
    gate.touch('A', 2000);
    expect(gate.admit('B', 2100)).toBe(true);
  });
});

describe('scan outcomes', () => {
  it('shows the checking state and the holder on success', () => {
    expect(pendingOutcome(CODE)).toEqual({ severity: 'info', title: 'Verificando entrada…', detail: CODE });
    expect(acceptedOutcome(CODE, '  Ana Pérez ')).toEqual({
      severity: 'success',
      title: 'Entrada válida: ingreso registrado',
      detail: `Ana Pérez · ${CODE}`,
    });
    expect(acceptedOutcome(CODE, null).detail).toBe(CODE);
    expect(notATicketOutcome().title).toBe('Este QR no es una entrada');
  });

  it('maps every admission rejection to its Spanish message', () => {
    expect(rejectedOutcome(CODE, apiError(409, 'Ticket was already checked in'))).toEqual({
      severity: 'warning',
      title: 'Esta entrada ya fue usada',
      detail: CODE,
    });
    expect(rejectedOutcome(CODE, apiError(404, 'Ticket not found for this event')).title).toBe('Entrada no válida para este evento');
    const unpaid = rejectedOutcome(CODE, apiError(409, 'Ticket payment is not confirmed'));
    expect(unpaid.title).toBe('Entrada no válida');
    expect(unpaid.detail).toContain('El pago no está confirmado.');
    expect(rejectedOutcome(CODE, apiError(409, 'Ticket is cancelled')).detail).toContain('anulada');
    expect(rejectedOutcome(CODE, apiError(409, 'Ticket is refunded')).detail).toContain('reembolsada');
    expect(rejectedOutcome(CODE, apiError(409, 'Ticket is not valid for admission')).detail).toContain('no permite el ingreso');
    expect(
      rejectedOutcome(CODE, apiError(409, 'Ticket admission is suspended pending refund or reversal reconciliation')).title,
    ).toBe('Entrada no válida');
  });

  it('reads the server text even when the client rewrote the error message', () => {
    const err = Object.assign(new Error('No pudimos completar la solicitud.'), {
      isAxiosError: true,
      response: { status: 409, data: 'Ticket was already checked in' },
    });
    expect(rejectedOutcome(CODE, err).title).toBe('Esta entrada ya fue usada');
  });

  it('explains a 403 as missing permission for this event', () => {
    expect(rejectedOutcome(CODE, apiError(403, 'Only the event organizer can check in tickets')).title).toBe(
      'Sin permiso para controlar este evento',
    );
  });

  it('says clearly that the admission is not confirmed without a connection', () => {
    const offline = rejectedOutcome(CODE, networkError());
    expect(offline.title).toBe(OFFLINE_TITLE);
    expect(OFFLINE_TITLE).toBe('Sin conexión: ingreso no confirmado');
    expect(offline.detail).toContain('necesita internet');
    expect(offline.detail).toContain('No dejes pasar todavía');
    expect(offline.detail).toContain('Esta entrada ya fue usada');
    expect(isConnectionFailure(networkError())).toBe(true);
    expect(isConnectionFailure(apiError(409, 'x'))).toBe(false);
    expect(isConnectionFailure(new Error('plain'))).toBe(false);
  });

  it('warns that a timed-out request may already have admitted the ticket', () => {
    const timeout = Object.assign(new Error('La solicitud tardó demasiado.'), { isAxiosError: true, code: 'ECONNABORTED' });
    const outcome = rejectedOutcome(CODE, timeout);
    expect(outcome.title).toBe('Sin respuesta del servidor: ingreso no confirmado');
    expect(outcome.detail).toContain('Esta entrada ya fue usada');
  });

  it('explains an already used reply that follows an unconfirmed attempt', () => {
    const used = rejectedOutcome(CODE, apiError(409, 'Ticket was already checked in'), true);
    expect(used.title).toBe('Esta entrada ya fue usada');
    expect(used.detail).toContain('intento anterior');
    expect(rejectedOutcome(CODE, apiError(409, 'Ticket was already checked in'), false).detail).toBe(CODE);
  });

  it('falls back to a retry hint for other failures', () => {
    expect(rejectedOutcome(CODE, apiError(500, 'boom')).title).toBe('No se pudo registrar el ingreso');
    expect(rejectedOutcome(CODE, apiError(401, 'Unauthorized')).title).toBe('Tu sesión terminó');
  });
});
