import Constants from 'expo-constants';

type TimeExtra = { defaultTimeZone?: string | null };

const expoExtra = Constants.expoConfig?.extra as TimeExtra | undefined;

/**
 * A build-time zone override. "UTC" is treated as unset: older release
 * pipelines exported it for every build, which showed a 20:00 Quito event as
 * 01:00 the next day. A phone that really is on UTC still resolves to UTC
 * through the device zone.
 */
export const buildTimeZoneOverride = (value: string | null | undefined): string => {
  const zone = value?.trim() ?? '';
  return zone.toUpperCase() === 'UTC' ? '' : zone;
};

export const DEFAULT_TZ =
  buildTimeZoneOverride(process.env.EXPO_PUBLIC_TZ) ||
  buildTimeZoneOverride(expoExtra?.defaultTimeZone) ||
  Intl.DateTimeFormat().resolvedOptions().timeZone ||
  'UTC';

/** The zone the phone is set to; never throws. */
export const deviceTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

/** True only for a zone the runtime can actually format with. */
export const isValidTimeZone = (value: string | null | undefined): value is string => {
  const zone = value?.trim();
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone }).format(0);
    return true;
  } catch {
    return false;
  }
};

/**
 * Zone used to render a moment of an event: the event's own zone when the API
 * provides one, then the user's saved zone, then the phone's zone. Invalid
 * stored values are skipped so rendering can never throw.
 */
export const resolveEventTimeZone = (
  eventTimeZone?: string | null,
  userTimeZone?: string | null,
): string => {
  if (isValidTimeZone(eventTimeZone)) return eventTimeZone.trim();
  if (isValidTimeZone(userTimeZone)) return userTimeZone.trim();
  return deviceTimeZone();
};

const toDate = (value: Date | string | number | null | undefined): Date | null => {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const zoneAbbreviation = (date: Date, timeZone: string, locale: string): string | null => {
  try {
    const part = new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', timeZoneName: 'short' })
      .formatToParts(date)
      .find((entry) => entry.type === 'timeZoneName');
    return part?.value?.trim() || null;
  } catch {
    return null;
  }
};

const wallClockKey = (date: Date, timeZone: string): string | null => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(date);
  } catch {
    return null;
  }
};

/**
 * Short label ("GMT-5") for the zone a moment is rendered in, or null when the
 * phone would show the same wall-clock time and no label is needed.
 */
export const eventTimeZoneLabel = (
  value: Date | string | number | null | undefined,
  timeZone: string,
  locale = 'es',
): string | null => {
  const date = toDate(value);
  if (!date || !isValidTimeZone(timeZone)) return null;
  const device = deviceTimeZone();
  if (timeZone === device) return null;
  const eventClock = wallClockKey(date, timeZone);
  if (eventClock && eventClock === wallClockKey(date, device)) return null;
  return zoneAbbreviation(date, timeZone, locale) ?? timeZone;
};

export type EventMomentStyle = 'date' | 'time' | 'dateTime' | 'longDateTime';

export type EventMomentOptions = {
  locale?: string | null;
  /** IANA zone of the event, when the API provides it. */
  eventTimeZone?: string | null;
  /** The user's saved zone (UserSettingsProvider `timezone`). */
  userTimeZone?: string | null;
  style?: EventMomentStyle;
  /** Append the zone label when it differs from the phone's zone. Default true. */
  withZoneLabel?: boolean;
  fallback?: string;
};

const MOMENT_FORMATS: Record<EventMomentStyle, Intl.DateTimeFormatOptions> = {
  date: { year: 'numeric', month: 'short', day: 'numeric' },
  time: { hour: '2-digit', minute: '2-digit' },
  dateTime: { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
  longDateTime: { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' },
};

/**
 * Single formatter for event dates and times. Every screen that shows when an
 * event happens goes through here so the same event never shows two times.
 */
export const formatEventMoment = (
  value: Date | string | number | null | undefined,
  options: EventMomentOptions = {},
): string => {
  const fallback = options.fallback ?? '—';
  const date = toDate(value);
  if (!date) return fallback;
  const locale = options.locale?.trim() || 'es';
  const style = options.style ?? 'dateTime';
  const timeZone = resolveEventTimeZone(options.eventTimeZone, options.userTimeZone);
  let text: string;
  try {
    text = new Intl.DateTimeFormat(locale, { ...MOMENT_FORMATS[style], timeZone }).format(date);
  } catch {
    try {
      text = new Intl.DateTimeFormat('es', { ...MOMENT_FORMATS[style], timeZone }).format(date);
    } catch {
      return fallback;
    }
  }
  if (style === 'date' || options.withZoneLabel === false) return text;
  const label = eventTimeZoneLabel(date, timeZone, locale);
  return label ? `${text} (${label})` : text;
};
