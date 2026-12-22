const mockGet = jest.fn();
const mockPost = jest.fn();

jest.mock('../src/api/client', () => ({
  get: (...args: unknown[]) => mockGet(...args),
  post: (...args: unknown[]) => mockPost(...args),
  put: jest.fn(),
  del: jest.fn(),
}));

import { Events } from '../src/api/events';

const CODE = 'TDF-0123456789ABCDEF0123456789ABCDEF';

describe('door check-in API client', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('posts the trimmed code, unchanged, to the event check-in route', async () => {
    mockPost.mockResolvedValue({
      ticketId: '5',
      ticketEventId: '42',
      ticketCode: CODE,
      ticketStatus: 'checked_in',
      ticketHolderName: 'Ana Pérez',
      ticketCheckedInAt: '2026-12-01T22:00:00Z',
    });

    const ticket = await Events.checkInTicket('42', `  ${CODE}\n`);

    expect(mockPost).toHaveBeenCalledWith('/social-events/events/42/tickets/check-in', {
      ticketCheckInTicketCode: CODE,
    });
    expect(ticket.holderName).toBe('Ana Pérez');
    expect(ticket.code).toBe(CODE);
  });

  it('keeps legacy codes exactly as typed', async () => {
    mockPost.mockResolvedValue({ ticketCode: 'abc-legacy', ticketStatus: 'checked_in' });
    await Events.checkInTicket('42', 'abc-legacy');
    expect(mockPost).toHaveBeenCalledWith('/social-events/events/42/tickets/check-in', {
      ticketCheckInTicketCode: 'abc-legacy',
    });
  });

  it('refuses a blank code or an invalid event without a request', async () => {
    await expect(Events.checkInTicket('42', '   ')).rejects.toThrow('Escribe el código de la entrada.');
    await expect(Events.checkInTicket('abc', CODE)).rejects.toThrow('Evento inválido.');
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('reads the event admin access level', async () => {
    mockGet.mockResolvedValueOnce({ eaaEventId: '42', eaaAccess: 'owner' });
    await expect(Events.getAdminAccess('42')).resolves.toBe('owner');
    expect(mockGet).toHaveBeenCalledWith('/social-events/events/42/admin-access');

    mockGet.mockResolvedValueOnce({ eaaEventId: '42', eaaAccess: 'admin' });
    await expect(Events.getAdminAccess('42')).resolves.toBe('admin');

    mockGet.mockResolvedValueOnce({ eaaEventId: '42', eaaAccess: 'none' });
    await expect(Events.getAdminAccess('42')).resolves.toBe('none');

    mockGet.mockResolvedValueOnce({ eaaEventId: '42', eaaAccess: 'superuser' });
    await expect(Events.getAdminAccess('42')).resolves.toBe('none');
  });
});
