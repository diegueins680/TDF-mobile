// Date and time typed by a person in the phone's local time.
// Used where no native picker is installed: a date field (DD/MM/AAAA) and a
// 24-hour time field (HH:mm), validated without ever rewriting what was typed.

const pad = (value: number): string => String(value).padStart(2, '0');

export const formatLocalDateInput = (date: Date): string =>
  `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;

export const formatLocalTimeInput = (date: Date): string =>
  `${pad(date.getHours())}:${pad(date.getMinutes())}`;

export type LocalDateParts = { year: number; month: number; day: number };
export type LocalTimeParts = { hours: number; minutes: number };

/** Accepts 13/12/2026, 13-12-2026, 13.12.2026 and 13122026. */
export const parseLocalDateInput = (text: string): LocalDateParts | null => {
  const value = text.trim();
  const match = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})$/.exec(value) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(value);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const probe = new Date(year, month - 1, day);
  // Rejects 31/02 and the like: the calendar must return the same day.
  if (probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day) return null;
  return { year, month, day };
};

/** Accepts 20:00, 8:30, 20.00, 20h00 and 2000 (24-hour clock). */
export const parseLocalTimeInput = (text: string): LocalTimeParts | null => {
  const value = text.trim().toLowerCase();
  const match = /^(\d{1,2})\s*[:.h]\s*(\d{2})$/.exec(value) ?? /^(\d{2})(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return { hours, minutes };
};

// One flat shape (not a discriminated union): this project compiles without
// strict null checks, where `ok` would not narrow the other fields.
export type LocalDateTimeResult = {
  ok: boolean;
  /** The parsed instant; null unless both fields are valid. */
  date: Date | null;
  dateInvalid: boolean;
  timeInvalid: boolean;
};

/** Combines both fields into an instant in the phone's zone. */
export const parseLocalDateTime = (dateText: string, timeText: string): LocalDateTimeResult => {
  const date = parseLocalDateInput(dateText);
  const time = parseLocalTimeInput(timeText);
  if (!date || !time) return { ok: false, date: null, dateInvalid: !date, timeInvalid: !time };
  return {
    ok: true,
    date: new Date(date.year, date.month - 1, date.day, time.hours, time.minutes, 0, 0),
    dateInvalid: false,
    timeInvalid: false,
  };
};

export const LOCAL_DATE_ERROR = 'Escribe la fecha como día/mes/año, por ejemplo 13/12/2026.';
export const LOCAL_TIME_ERROR = 'Escribe la hora en formato de 24 horas, por ejemplo 20:00.';
