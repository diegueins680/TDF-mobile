import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { VoucherRedeemEntry } from '../src/components/events/VoucherRedeemEntry';
import { EventIncentive } from '../src/api/eventIncentive';
import { Events } from '../src/api/events';

let mockOnScan: ((result: { data: string }) => void) | null = null;
let mockAuth: { token: string | null; partyId: string | null } = { token: 'Bearer t', partyId: '9' };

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

const CODE_A = 'TDFV-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const CODE_B = 'TDFV-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TICKET_CODE = 'TDF-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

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
      <VoucherRedeemEntry eventId="388" eventTitle="BLUE NIGHT" />
    </QueryClientProvider>,
  );
};

const openScanner = async () => {
  renderEntry();
  fireEvent.press(await screen.findByText('Escanear vouchers'));
  await waitFor(() => expect(mockOnScan).not.toBeNull());
};

describe('VoucherRedeemEntry', () => {
  let now = 1_000_000;
  let nowSpy: jest.SpyInstance<number, []>;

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
  });

  afterEach(() => {
    nowSpy.mockRestore();
  });

  it('shows the offer and the counts to the organizer', async () => {
    renderEntry();
    expect(await screen.findByText('Canjeados: 1 de 6')).toBeTruthy();
    expect(screen.getByText(/Cada voucher vale por un trago gratis/)).toBeTruthy();
    expect(screen.getByText('Crear cuenta: 1 de 4')).toBeTruthy();
    expect(screen.getByText('Seguir a Blue Records: 0 de 2')).toBeTruthy();
  });

  it('is hidden and asks for no campaign without event access', async () => {
    getAdminAccess.mockResolvedValue('none');
    renderEntry();
    await waitFor(() => expect(getAdminAccess).toHaveBeenCalledWith('388'));
    await settle();
    expect(screen.queryByText('Escanear vouchers')).toBeNull();
    expect(getCampaign).not.toHaveBeenCalled();
    expect(getSummary).not.toHaveBeenCalled();
  });

  it('is hidden and asks nothing when signed out', async () => {
    mockAuth = { token: null, partyId: null };
    renderEntry();
    await settle();
    expect(screen.queryByText('Escanear vouchers')).toBeNull();
    expect(getAdminAccess).not.toHaveBeenCalled();
  });

  it('is hidden on an event without a campaign', async () => {
    getCampaign.mockResolvedValue(null);
    renderEntry();
    await waitFor(() => expect(getCampaign).toHaveBeenCalledWith('388'));
    await settle();
    expect(screen.queryByText('Escanear vouchers')).toBeNull();
    expect(getSummary).not.toHaveBeenCalled();
  });

  it('redeems scanned and typed vouchers and refreshes the counts', async () => {
    redeem.mockResolvedValueOnce(redemption('Ana Pérez')).mockResolvedValueOnce(redemption('Luis'));
    await openScanner();
    const summaryCalls = getSummary.mock.calls.length;

    scan(` ${CODE_A.toLowerCase()} `);
    expect(await screen.findByText('Voucher válido: entrega un trago gratis')).toBeTruthy();
    expect(screen.getByText(`Ana Pérez · ${CODE_A}`)).toBeTruthy();

    fireEvent.changeText(screen.getByLabelText('Código del voucher'), CODE_B);
    fireEvent.press(screen.getByText('Canjear'));
    await waitFor(() => expect(screen.getByText(`Luis · ${CODE_B}`)).toBeTruthy());

    expect(redeem.mock.calls).toEqual([
      ['388', CODE_A],
      ['388', CODE_B],
    ]);
    expect(checkIn).not.toHaveBeenCalled();
    expect(screen.getByText('Vouchers canjeados en esta sesión: 2')).toBeTruthy();
    await waitFor(() => expect(getSummary.mock.calls.length).toBeGreaterThan(summaryCalls));
  });

  it('says when a voucher was already redeemed, expired or belongs elsewhere', async () => {
    redeem
      .mockRejectedValueOnce(apiError(409, 'incentive_voucher_used: This voucher was already redeemed'))
      .mockRejectedValueOnce(apiError(409, 'incentive_voucher_expired: This voucher has expired'))
      .mockRejectedValueOnce(apiError(404, 'incentive_voucher_unknown: No voucher of this event has that code'));
    await openScanner();

    scan(CODE_A);
    expect(await screen.findByText('Este voucher ya fue canjeado')).toBeTruthy();
    now += 10_000;
    scan(CODE_B);
    expect(await screen.findByText('Voucher vencido')).toBeTruthy();
    now += 10_000;
    scan(CODE_A);
    expect(await screen.findByText('Voucher no válido para este evento')).toBeTruthy();
    expect(screen.queryByText(/Vouchers canjeados en esta sesión/)).toBeNull();
  });

  it('does not send a ticket QR or any other QR', async () => {
    await openScanner();
    scan(TICKET_CODE);
    expect(await screen.findByText('Este QR no es un voucher')).toBeTruthy();
    now += 10_000;
    scan('https://www.tdfrecords.net/eventos/388?signup=1');
    expect(screen.getByText('Este QR no es un voucher')).toBeTruthy();
    expect(redeem).not.toHaveBeenCalled();
    expect(checkIn).not.toHaveBeenCalled();
  });

  it('treats "already redeemed" after a lost connection as the earlier redemption', async () => {
    redeem
      .mockRejectedValueOnce(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }))
      .mockRejectedValueOnce(apiError(409, 'incentive_voucher_used: This voucher was already redeemed'));
    await openScanner();

    scan(CODE_A);
    expect(await screen.findByText('Sin conexión: canje no confirmado')).toBeTruthy();
    now += 10_000;
    scan(CODE_A);
    expect(await screen.findByText('Este voucher ya fue canjeado')).toBeTruthy();
    expect(screen.getByText(/Quedó registrado en el intento anterior/)).toBeTruthy();
  });
});
