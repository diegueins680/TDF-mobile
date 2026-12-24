import React from 'react';
import { Linking } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { EventQrScanEntry } from '../src/components/events/EventQrScanEntry';
import { EventIncentive } from '../src/api/eventIncentive';
import { Events } from '../src/api/events';
import type { EventTicket } from '../src/types';

let mockOnScan: ((result: { data: string }) => void) | null = null;
let mockAuth: { token: string | null; partyId: string | null } = { token: 'Bearer t', partyId: '9' };
const mockPush = jest.fn();

jest.mock('expo-camera', () => {
  const ReactActual = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const permission = { granted: true, status: 'granted', canAskAgain: true };
  return {
    CameraView: (props: { testID?: string; onBarcodeScanned?: (result: { data: string }) => void }) => {
      mockOnScan = props.onBarcodeScanned ?? null;
      return ReactActual.createElement(View, { testID: props.testID });
    },
    useCameraPermissions: () => [permission, jest.fn(async () => permission)],
  };
});

jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => jest.requireActual('react').useEffect(effect, [effect]),
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'MaterialCommunityIcons' }));

jest.mock('../src/utils/haptics', () => ({
  notificationSuccess: jest.fn(async () => undefined),
  notificationError: jest.fn(async () => undefined),
}));

jest.mock('../src/api/events', () => ({
  Events: { checkInTicket: jest.fn(), getAdminAccess: jest.fn() },
}));

jest.mock('../src/api/eventIncentive', () => ({
  EventIncentive: { getCampaign: jest.fn(), redeem: jest.fn(), getSummary: jest.fn() },
}));

jest.mock('../src/providers/AuthProvider', () => ({
  useAuth: () => mockAuth,
}));

const VOUCHER_A = 'TDFV-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const VOUCHER_B = 'TDFV-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TICKET_A = 'TDF-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const TICKET_B = 'TDF-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

const getAdminAccess = jest.mocked(Events.getAdminAccess);
const checkIn = jest.mocked(Events.checkInTicket);
const getCampaign = jest.mocked(EventIncentive.getCampaign);
const redeem = jest.mocked(EventIncentive.redeem);
const getSummary = jest.mocked(EventIncentive.getSummary);

const campaign = {
  incentiveText: 'un trago gratis',
  validFrom: '2026-12-27T00:00:00Z',
  validUntil: '2026-12-27T07:00:00Z',
  followName: 'Blue Records',
};

const redemption = (holderName: string) => ({
  action: 'account',
  incentiveText: 'un trago gratis',
  holderName,
  redeemedAt: '2026-12-27T01:00:00Z',
});

const ticket = (code: string, holderName: string): EventTicket => ({
  id: '1',
  eventId: '388',
  tierId: '3',
  orderId: '9',
  code,
  status: 'checked_in',
  holderName,
});

const apiError = (status: number, body: string) =>
  Object.assign(new Error(body), { isAxiosError: true, response: { status, data: body } });

const scan = (data: string) => {
  act(() => {
    mockOnScan?.({ data });
  });
};

const settle = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

const renderEntry = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <EventQrScanEntry eventId="388" eventTitle="BLUE NIGHT" />
    </QueryClientProvider>,
  );
};

const openScanner = async () => {
  renderEntry();
  fireEvent.press(await screen.findByText('Escanear QR'));
  await waitFor(() => expect(mockOnScan).not.toBeNull());
};

describe('EventQrScanEntry', () => {
  let now = 1_000_000;
  let nowSpy: jest.SpyInstance<number, []>;
  let openUrlSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    getAdminAccess.mockReset().mockResolvedValue('owner');
    getCampaign.mockReset().mockResolvedValue(campaign);
    getSummary.mockReset().mockResolvedValue([
      { action: 'account', issued: 4, redeemed: 1 },
      { action: 'follow', issued: 2, redeemed: 0 },
    ]);
    redeem.mockReset();
    checkIn.mockReset();
    mockAuth = { token: 'Bearer t', partyId: '9' };
    mockOnScan = null;
    now = 1_000_000;
    nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => now);
    openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  });

  afterEach(() => {
    nowSpy.mockRestore();
    openUrlSpy.mockRestore();
  });

  it('is hidden and asks for no campaign without event access', async () => {
    getAdminAccess.mockResolvedValue('none');
    renderEntry();
    await waitFor(() => expect(getAdminAccess).toHaveBeenCalledWith('388'));
    await settle();
    expect(screen.queryByText('Escanear QR')).toBeNull();
    expect(getCampaign).not.toHaveBeenCalled();
    expect(getSummary).not.toHaveBeenCalled();
  });

  it('is hidden and asks nothing when signed out', async () => {
    mockAuth = { token: null, partyId: null };
    renderEntry();
    await settle();
    expect(screen.queryByText('Escanear QR')).toBeNull();
    expect(getAdminAccess).not.toHaveBeenCalled();
  });

  it('is hidden when the access check fails', async () => {
    getAdminAccess.mockRejectedValue(new Error('offline'));
    renderEntry();
    await waitFor(() => expect(getAdminAccess).toHaveBeenCalled());
    await settle();
    expect(screen.queryByText('Escanear QR')).toBeNull();
  });

  it.each([
    ['owner', 'Eres el organizador.'],
    ['admin', 'Administras este evento.'],
  ] as const)('is shown for the %s of an event without vouchers and opens the scanner', async (access, copy) => {
    getAdminAccess.mockResolvedValue(access);
    getCampaign.mockResolvedValue(null);
    renderEntry();
    expect(await screen.findByText('Escanear QR')).toBeTruthy();
    expect(screen.getByText(new RegExp(copy))).toBeTruthy();
    await settle();
    expect(getSummary).not.toHaveBeenCalled();
    expect(screen.queryByText(/Vouchers canjeados/)).toBeNull();
    fireEvent.press(screen.getByText('Escanear QR'));
    expect(screen.getByTestId('ticketCheckInCamera')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Cerrar el escáner del evento'));
    expect(screen.queryByTestId('ticketCheckInCamera')).toBeNull();
  });

  it('shows the voucher counts on an event with a campaign', async () => {
    renderEntry();
    expect(await screen.findByText('Vouchers canjeados: 1 de 6')).toBeTruthy();
    expect(screen.getByText(/los vouchers de un trago gratis/)).toBeTruthy();
    expect(screen.getByText('Crear cuenta: 1 de 4')).toBeTruthy();
    expect(screen.getByText('Seguir a Blue Records: 0 de 2')).toBeTruthy();
  });

  it('checks in a ticket and redeems a voucher from the same scanner', async () => {
    checkIn.mockResolvedValueOnce(ticket(TICKET_A, 'Ana Pérez')).mockResolvedValueOnce(ticket(TICKET_B, 'Eva'));
    redeem.mockResolvedValueOnce(redemption('Luis')).mockResolvedValueOnce(redemption('Sol'));
    await openScanner();
    const summaryCalls = getSummary.mock.calls.length;

    scan(` ${TICKET_A} `);
    expect(await screen.findByText('Entrada válida: ingreso registrado')).toBeTruthy();
    expect(screen.getByText(`Ana Pérez · ${TICKET_A}`)).toBeTruthy();

    scan(VOUCHER_A.toLowerCase());
    expect(await screen.findByText('Voucher válido: entrega un trago gratis')).toBeTruthy();
    expect(screen.getByText(`Luis · ${VOUCHER_A}`)).toBeTruthy();

    const field = screen.getByLabelText('Código de la entrada o del voucher');
    fireEvent.changeText(field, VOUCHER_B);
    fireEvent.press(screen.getByText('Registrar'));
    await waitFor(() => expect(screen.getByText(`Sol · ${VOUCHER_B}`)).toBeTruthy());
    fireEvent.changeText(field, TICKET_B);
    fireEvent.press(screen.getByText('Registrar'));
    await waitFor(() => expect(screen.getByText(`Eva · ${TICKET_B}`)).toBeTruthy());

    expect(checkIn.mock.calls).toEqual([['388', TICKET_A], ['388', TICKET_B]]);
    expect(redeem.mock.calls).toEqual([['388', VOUCHER_A], ['388', VOUCHER_B]]);
    expect(screen.getByText('Entradas y vouchers registrados en esta sesión: 4')).toBeTruthy();
    await waitFor(() => expect(getSummary.mock.calls.length).toBeGreaterThan(summaryCalls));
  });

  it('words each refusal for what was scanned', async () => {
    redeem
      .mockRejectedValueOnce(apiError(409, 'incentive_voucher_used: This voucher was already redeemed'))
      .mockRejectedValueOnce(apiError(409, 'incentive_voucher_expired: This voucher has expired'))
      .mockRejectedValueOnce(apiError(404, 'incentive_voucher_unknown: No voucher of this event has that code'));
    checkIn
      .mockRejectedValueOnce(apiError(409, 'Ticket already checked in'))
      .mockRejectedValueOnce(apiError(404, 'Ticket not found'));
    await openScanner();

    scan(VOUCHER_A);
    expect(await screen.findByText('Este voucher ya fue canjeado')).toBeTruthy();
    now += 10_000;
    scan(VOUCHER_B);
    expect(await screen.findByText('Voucher vencido')).toBeTruthy();
    now += 10_000;
    scan(VOUCHER_A);
    expect(await screen.findByText('Voucher no válido para este evento')).toBeTruthy();
    now += 10_000;
    scan(TICKET_A);
    expect(await screen.findByText('Esta entrada ya fue usada')).toBeTruthy();
    now += 10_000;
    scan(TICKET_B);
    expect(await screen.findByText('Entrada no válida para este evento')).toBeTruthy();
    expect(screen.queryByText(/registrados en esta sesión/)).toBeNull();
  });

  it('treats "already redeemed" after a lost connection as the earlier redemption', async () => {
    redeem
      .mockRejectedValueOnce(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }))
      .mockRejectedValueOnce(apiError(409, 'incentive_voucher_used: This voucher was already redeemed'));
    await openScanner();

    scan(VOUCHER_A);
    expect(await screen.findByText('Sin conexión: canje no confirmado')).toBeTruthy();
    now += 10_000;
    scan(VOUCHER_A);
    expect(await screen.findByText('Este voucher ya fue canjeado')).toBeTruthy();
    expect(screen.getByText(/Quedó registrado en el intento anterior/)).toBeTruthy();
  });

  it('recognises TDF links without sending them as tickets', async () => {
    await openScanner();

    scan('https://www.tdfrecords.net/eventos/388?signup=1');
    expect(await screen.findByText('Es el QR de la página de este evento')).toBeTruthy();

    now += 10_000;
    scan('https://www.tdfrecords.net/eventos/141');
    expect(await screen.findByText('Es el QR de otro evento de TDF')).toBeTruthy();
    fireEvent.press(screen.getByText('Abrir ese evento'));
    expect(mockPush).toHaveBeenCalledWith('/eventDetail?eventId=141');
    expect(screen.queryByTestId('ticketCheckInCamera')).toBeNull();

    fireEvent.press(screen.getByText('Escanear QR'));
    now += 10_000;
    scan('https://www.tdfrecords.net/app');
    expect(await screen.findByText('Página de TDF')).toBeTruthy();
    fireEvent.press(screen.getByText('Abrir en el navegador'));
    expect(openUrlSpy).toHaveBeenCalledWith('https://www.tdfrecords.net/app');

    expect(checkIn).not.toHaveBeenCalled();
    expect(redeem).not.toHaveBeenCalled();
    expect(screen.queryByText(/registrados en esta sesión/)).toBeNull();
  });

  it('refuses a QR from another site, a contact card and a malformed voucher', async () => {
    await openScanner();
    for (const data of [
      'https://evil.example/eventos/388',
      'http://www.tdfrecords.net/eventos/388',
      'BEGIN:VCARD\nFN:Ana\nEND:VCARD',
      'TDFV-123',
    ]) {
      now += 10_000;
      scan(data);
      expect(screen.getByText('Este QR no es de TDF')).toBeTruthy();
    }
    expect(checkIn).not.toHaveBeenCalled();
    expect(redeem).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    expect(openUrlSpy).not.toHaveBeenCalled();
  });
});
