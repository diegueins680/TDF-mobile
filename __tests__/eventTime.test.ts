import {
  buildTimeZoneOverride,
  eventTimeZoneLabel,
  formatEventMoment,
  isValidTimeZone,
  resolveEventTimeZone,
} from '../src/lib/time';

jest.mock('expo-constants', () => ({ expoConfig: { extra: {} } }));

// 20:00 in Quito (UTC-5) is 01:00 UTC the next day.
const QUITO_SHOW = '2026-12-13T01:00:00Z';

describe('event time formatting', () => {
  it('renders an event in its own zone, not in UTC', () => {
    const text = formatEventMoment(QUITO_SHOW, {
      locale: 'es', eventTimeZone: 'America/Guayaquil', userTimeZone: 'UTC', withZoneLabel: false,
    });
    expect(text).toContain('12 dic 2026');
    expect(text).toContain('20:00');
  });

  it('falls back to the user zone, then to the device zone', () => {
    expect(resolveEventTimeZone(null, 'Europe/Berlin')).toBe('Europe/Berlin');
    expect(resolveEventTimeZone('America/Guayaquil', 'Europe/Berlin')).toBe('America/Guayaquil');
    expect(resolveEventTimeZone(undefined, undefined)).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    expect(formatEventMoment(QUITO_SHOW, { locale: 'es', userTimeZone: 'Europe/Berlin', style: 'time', withZoneLabel: false }))
      .toBe('02:00');
  });

  it('never throws on an invalid stored zone', () => {
    expect(isValidTimeZone('Quito/Ecuador')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone('America/Guayaquil')).toBe(true);
    expect(resolveEventTimeZone('Not/AZone', 'Also/Wrong')).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    expect(() => formatEventMoment(QUITO_SHOW, { eventTimeZone: 'Not/AZone', userTimeZone: 'Also/Wrong' })).not.toThrow();
    expect(formatEventMoment('not a date', { fallback: 'Fecha por confirmar' })).toBe('Fecha por confirmar');
    expect(formatEventMoment(null)).toBe('—');
  });

  it('labels the zone only when the phone would show a different time', () => {
    const device = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    expect(eventTimeZoneLabel(QUITO_SHOW, device)).toBeNull();
    const other = device === 'Asia/Tokyo' ? 'America/Guayaquil' : 'Asia/Tokyo';
    const label = eventTimeZoneLabel(QUITO_SHOW, other, 'es');
    expect(label).toEqual(expect.any(String));
    expect(formatEventMoment(QUITO_SHOW, { locale: 'es', eventTimeZone: other })).toContain(`(${label})`);
    expect(formatEventMoment(QUITO_SHOW, { locale: 'es', eventTimeZone: other, style: 'date' })).not.toContain('(');
  });
});

describe('build-time zone override', () => {
  it('treats a forced UTC as unset and keeps a real zone', () => {
    expect(buildTimeZoneOverride('UTC')).toBe('');
    expect(buildTimeZoneOverride(' utc ')).toBe('');
    expect(buildTimeZoneOverride(undefined)).toBe('');
    expect(buildTimeZoneOverride(' America/Guayaquil ')).toBe('America/Guayaquil');
  });
});
