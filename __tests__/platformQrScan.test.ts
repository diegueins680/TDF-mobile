import { classifyPlatformQr, readPlatformQr } from '../src/lib/platformQrScan';

const TICKET = 'TDF-0123456789ABCDEF0123456789ABCDEF';
const VOUCHER = 'TDFV-0123456789ABCDEF0123456789ABCDEF';

describe('classifyPlatformQr', () => {
  it('reads tickets, including legacy codes and ticket links', () => {
    expect(classifyPlatformQr(` ${TICKET} `)).toEqual({ kind: 'ticket', code: TICKET });
    expect(classifyPlatformQr('abc-legacy')).toEqual({ kind: 'ticket', code: 'abc-legacy' });
    expect(classifyPlatformQr(`https://www.tdfrecords.net/entradas?code=${TICKET}`)).toEqual({ kind: 'ticket', code: TICKET });
  });

  it('reads vouchers in any case and refuses malformed ones', () => {
    expect(classifyPlatformQr(VOUCHER.toLowerCase())).toEqual({ kind: 'voucher', code: VOUCHER });
    expect(classifyPlatformQr('TDFV-123')).toBeNull();
    expect(classifyPlatformQr(`${VOUCHER}0`)).toBeNull();
  });

  it('reads TDF event pages, app links and other TDF pages', () => {
    expect(classifyPlatformQr('https://www.tdfrecords.net/eventos/388?signup=1')).toEqual({ kind: 'event', eventId: '388' });
    expect(classifyPlatformQr('https://tdfrecords.net/social/eventos/141/')).toEqual({ kind: 'event', eventId: '141' });
    expect(classifyPlatformQr('tdf://event/388')).toEqual({ kind: 'route', route: '/eventDetail?eventId=388' });
    expect(classifyPlatformQr('https://www.tdfrecords.net/app')).toEqual({ kind: 'web', url: 'https://www.tdfrecords.net/app' });
  });

  it('refuses other sites, look-alike hosts, plain http and free text', () => {
    expect(classifyPlatformQr('https://evil.example/eventos/388')).toBeNull();
    expect(classifyPlatformQr('https://www.tdfrecords.net.evil.example/eventos/388')).toBeNull();
    expect(classifyPlatformQr('https://www.tdfrecords.net@evil.example/eventos/388')).toBeNull();
    expect(classifyPlatformQr('http://www.tdfrecords.net/eventos/388')).toBeNull();
    expect(classifyPlatformQr('javascript://www.tdfrecords.net/eventos/388')).toBeNull();
    expect(classifyPlatformQr('BEGIN:VCARD\nFN:Ana\nEND:VCARD')).toBeNull();
    expect(classifyPlatformQr('')).toBeNull();
  });
});

describe('readPlatformQr', () => {
  it('answers the code for tickets and vouchers and the link itself otherwise', () => {
    expect(readPlatformQr(` ${VOUCHER.toLowerCase()} `)).toBe(VOUCHER);
    expect(readPlatformQr(TICKET)).toBe(TICKET);
    expect(readPlatformQr(' https://www.tdfrecords.net/eventos/388 ')).toBe('https://www.tdfrecords.net/eventos/388');
    expect(readPlatformQr('https://evil.example/x')).toBeNull();
  });
});
