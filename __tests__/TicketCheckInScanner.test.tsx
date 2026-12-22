import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { TicketCheckInScanner } from '../src/components/tickets/TicketCheckInScanner';
import { TicketDoorCheckInEntry } from '../src/components/tickets/TicketDoorCheckInEntry';
import { Events } from '../src/api/events';
import type { EventTicket } from '../src/types';

type Permission = { granted: boolean; status: string; canAskAgain: boolean } | null;

let mockPermission: Permission = { granted: true, status: 'granted', canAskAgain: true };
const mockRequestPermission = jest.fn(async () => mockPermission);
let mockOnScan: ((result: { data: string }) => void) | null = null;
let mockAuth: { token: string | null; partyId: string | null } = { token: 'Bearer t', partyId: '7' };

jest.mock('expo-camera', () => {
  const ReactActual = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    CameraView: (props: { testID?: string; onBarcodeScanned?: (result: { data: string }) => void }) => {
      mockOnScan = props.onBarcodeScanned ?? null;
      return ReactActual.createElement(View, { testID: props.testID });
    },
    useCameraPermissions: () => [mockPermission, mockRequestPermission],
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

jest.mock('../src/providers/AuthProvider', () => ({
  useAuth: () => mockAuth,
}));

const CODE_A = 'TDF-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const CODE_B = 'TDF-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

const checkIn = jest.mocked(Events.checkInTicket);
const getAdminAccess = jest.mocked(Events.getAdminAccess);

const ticket = (code: string, holderName: string): EventTicket => ({
  id: '1',
  eventId: '42',
  tierId: '3',
  orderId: '9',
  code,
  status: 'checked_in',
  holderName,
});

const apiError = (status: number, body: string) =>
  Object.assign(new Error(body), { isAxiosError: true, response: { status, data: body } });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const scan = (data: string) => {
  act(() => {
    mockOnScan?.({ data });
  });
};

describe('TicketCheckInScanner', () => {
  let now = 1_000_000;
  let nowSpy: jest.SpyInstance<number, []>;

  beforeEach(() => {
    jest.clearAllMocks();
    checkIn.mockReset();
    getAdminAccess.mockReset();
    mockPermission = { granted: true, status: 'granted', canAskAgain: true };
    mockOnScan = null;
    now = 1_000_000;
    nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    nowSpy.mockRestore();
  });

  it('sends scanned and typed codes through the same check-in call', async () => {
    checkIn.mockResolvedValueOnce(ticket(CODE_A, 'Ana Pérez')).mockResolvedValueOnce(ticket(CODE_B, 'Luis'));
    render(<TicketCheckInScanner eventId="42" eventTitle="Patch Culture" onClose={jest.fn()} />);

    scan(`  ${CODE_A} `);
    expect(await screen.findByText('Entrada válida: ingreso registrado')).toBeTruthy();
    expect(screen.getByText(`Ana Pérez · ${CODE_A}`)).toBeTruthy();

    fireEvent.changeText(screen.getByLabelText('Código de la entrada'), ` ${CODE_B} `);
    fireEvent.press(screen.getByText('Registrar ingreso'));
    await waitFor(() => expect(screen.getByText(`Luis · ${CODE_B}`)).toBeTruthy());

    expect(checkIn.mock.calls).toEqual([
      ['42', CODE_A],
      ['42', CODE_B],
    ]);
    expect(screen.getByText('Ingresos registrados en esta sesión: 2')).toBeTruthy();
  });

  it('sends a QR held in view once, even across a slow request', async () => {
    const pending = deferred<EventTicket>();
    checkIn.mockReturnValueOnce(pending.promise);
    render(<TicketCheckInScanner eventId="42" onClose={jest.fn()} />);

    scan(CODE_A);
    expect(screen.getByText('Verificando entrada…')).toBeTruthy();
    // The camera keeps reporting the QR while the request is in flight.
    for (let i = 0; i < 20; i += 1) {
      now += 500;
      scan(CODE_A);
    }
    await act(async () => {
      pending.resolve(ticket(CODE_A, 'Ana'));
    });
    expect(screen.getByText('Entrada válida: ingreso registrado')).toBeTruthy();
    // Still held after the answer: never re-sent, so success never turns into "ya fue usada".
    for (let i = 0; i < 20; i += 1) {
      now += 500;
      scan(CODE_A);
    }
    expect(checkIn).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Esta entrada ya fue usada')).toBeNull();
  });

  it('shows an already used ticket, then admits the next one', async () => {
    checkIn
      .mockRejectedValueOnce(apiError(409, 'Ticket was already checked in'))
      .mockResolvedValueOnce(ticket(CODE_B, 'Luis'));
    render(<TicketCheckInScanner eventId="42" onClose={jest.fn()} />);

    scan(CODE_A);
    expect(await screen.findByText('Esta entrada ya fue usada')).toBeTruthy();
    now += 300;
    scan(CODE_B);
    expect(await screen.findByText('Entrada válida: ingreso registrado')).toBeTruthy();
    expect(checkIn.mock.calls).toEqual([
      ['42', CODE_A],
      ['42', CODE_B],
    ]);
  });

  it('says there is no connection, admits nobody and queues nothing', async () => {
    checkIn.mockRejectedValueOnce(
      Object.assign(new Error('No pudimos conectar.'), { isAxiosError: true, code: 'ERR_NETWORK', response: undefined }),
    );
    render(<TicketCheckInScanner eventId="42" onClose={jest.fn()} />);

    scan(CODE_A);
    expect(await screen.findByText('Sin conexión: ingreso no confirmado')).toBeTruthy();
    expect(screen.queryByText(/Ingresos registrados/)).toBeNull();
    // Held in view afterwards: nothing is retried or queued in the background.
    for (let i = 0; i < 10; i += 1) {
      now += 500;
      scan(CODE_A);
    }
    await act(async () => {
      await Promise.resolve();
    });
    expect(checkIn).toHaveBeenCalledTimes(1);
  });

  it('reconciles an unconfirmed attempt when the retry says the ticket was used', async () => {
    checkIn
      .mockRejectedValueOnce(Object.assign(new Error('x'), { isAxiosError: true, code: 'ERR_NETWORK', response: undefined }))
      .mockRejectedValueOnce(apiError(409, 'Ticket was already checked in'));
    render(<TicketCheckInScanner eventId="42" onClose={jest.fn()} />);

    scan(CODE_A);
    expect(await screen.findByText('Sin conexión: ingreso no confirmado')).toBeTruthy();
    now += 10_000;
    scan(CODE_A);
    expect(await screen.findByText('Esta entrada ya fue usada')).toBeTruthy();
    expect(screen.getByText(/Quedó registrada en el intento anterior/)).toBeTruthy();
    expect(checkIn).toHaveBeenCalledTimes(2);
  });

  it('shows the permission message on a 403', async () => {
    checkIn.mockRejectedValueOnce(apiError(403, 'Only the event organizer can check in tickets'));
    render(<TicketCheckInScanner eventId="42" onClose={jest.fn()} />);

    fireEvent.changeText(screen.getByLabelText('Código de la entrada'), CODE_A);
    fireEvent.press(screen.getByText('Registrar ingreso'));
    expect(await screen.findByText('Sin permiso para controlar este evento')).toBeTruthy();
  });

  it('rejects a QR that is not a ticket without calling the server', () => {
    render(<TicketCheckInScanner eventId="42" onClose={jest.fn()} />);
    scan('https://example.com/menu');
    expect(screen.getByText('Este QR no es una entrada')).toBeTruthy();
    expect(checkIn).not.toHaveBeenCalled();
  });

  it('explains a denied camera and still offers the typed code', async () => {
    mockPermission = { granted: false, status: 'denied', canAskAgain: false };
    checkIn.mockResolvedValueOnce(ticket(CODE_A, 'Ana'));
    render(<TicketCheckInScanner eventId="42" onClose={jest.fn()} />);

    expect(screen.getByText(/No tenemos permiso para usar la cámara/)).toBeTruthy();
    expect(screen.getByText('Abrir ajustes')).toBeTruthy();
    expect(screen.queryByTestId('ticketCheckInCamera')).toBeNull();
    expect(mockRequestPermission).not.toHaveBeenCalled();

    fireEvent.changeText(screen.getByLabelText('Código de la entrada'), CODE_A);
    fireEvent.press(screen.getByText('Registrar ingreso'));
    expect(await screen.findByText('Entrada válida: ingreso registrado')).toBeTruthy();
    expect(checkIn).toHaveBeenCalledWith('42', CODE_A);
  });

  it('asks for the camera once when the system has not asked yet', () => {
    mockPermission = { granted: false, status: 'undetermined', canAskAgain: true };
    render(<TicketCheckInScanner eventId="42" onClose={jest.fn()} />);
    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Permitir cámara')).toBeTruthy();
  });

  it('releases the camera and closes when the screen loses focus', () => {
    const onClose = jest.fn();
    const view = render(<TicketCheckInScanner eventId="42" onClose={onClose} />);
    expect(screen.getByTestId('ticketCheckInCamera')).toBeTruthy();
    view.unmount();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('TicketDoorCheckInEntry', () => {
  const renderEntry = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    return render(
      <QueryClientProvider client={client}>
        <TicketDoorCheckInEntry eventId="42" eventTitle="Patch Culture" />
      </QueryClientProvider>,
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    checkIn.mockReset();
    getAdminAccess.mockReset();
    mockAuth = { token: 'Bearer t', partyId: '7' };
    mockPermission = { granted: true, status: 'granted', canAskAgain: true };
  });

  it('is hidden for a signed-in party without event access', async () => {
    getAdminAccess.mockResolvedValueOnce('none');
    renderEntry();
    await waitFor(() => expect(getAdminAccess).toHaveBeenCalledWith('42'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByText('Escanear entradas')).toBeNull();
  });

  it('is hidden and asks nothing when signed out', () => {
    mockAuth = { token: null, partyId: null };
    renderEntry();
    expect(getAdminAccess).not.toHaveBeenCalled();
    expect(screen.queryByText('Escanear entradas')).toBeNull();
  });

  it('is hidden when the access check fails', async () => {
    getAdminAccess.mockRejectedValue(new Error('offline'));
    renderEntry();
    await waitFor(() => expect(getAdminAccess).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByText('Escanear entradas')).toBeNull();
  });

  it.each([
    ['owner', 'Eres el organizador.'],
    ['admin', 'Administras este evento.'],
  ] as const)('is shown for the %s and opens the scanner', async (access, copy) => {
    getAdminAccess.mockResolvedValueOnce(access);
    renderEntry();
    expect(await screen.findByText('Escanear entradas')).toBeTruthy();
    expect(screen.getByText(new RegExp(copy))).toBeTruthy();
    fireEvent.press(screen.getByText('Escanear entradas'));
    expect(screen.getAllByText('Control de entradas')).toHaveLength(2);
    expect(screen.getByTestId('ticketCheckInCamera')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Cerrar el control de entradas'));
    expect(screen.queryByTestId('ticketCheckInCamera')).toBeNull();
  });
});
