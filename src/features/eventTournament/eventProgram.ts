/**
 * Reads the hour-by-hour program and the food notes an organizer writes into
 * an event description, e.g. "14:00 Recepción con canelazo. 15:00 Banda de
 * Pueblo." Nothing is invented: an event without times has no program.
 */
export type ProgramSlot = { time: string; text: string };

const TIME = /(?:^|[\s.;,(])([01]?\d|2[0-3])[:h]([0-5]\d)\s+/g;

export function eventProgram(description: string | null | undefined): ProgramSlot[] {
  if (!description) return [];
  const marks: { index: number; end: number; time: string }[] = [];
  for (const match of description.matchAll(TIME)) {
    const start = (match.index ?? 0) + match[0].indexOf(match[1]);
    marks.push({ index: start, end: (match.index ?? 0) + match[0].length, time: `${match[1].padStart(2, '0')}:${match[2]}` });
  }
  if (marks.length < 2) return [];
  return marks.map((mark, i) => {
    const raw = description.slice(mark.end, marks[i + 1]?.index ?? description.length);
    // A slot ends at its first sentence: later sentences are prices or notes.
    const sentence = raw.split(/(?<=[^\d\s])\.\s/)[0] ?? raw;
    const text = sentence.replace(/[\s.;,]+$/, '').replace(/\s+/g, ' ').trim();
    return { time: mark.time, text };
  }).filter((slot) => slot.text.length > 0);
}

const FOOD = /\b(comida|bebidas?|hornado|empanadas|food|drinks)\b/i;

/** The description sentences about food and drink, if any. */
export function eventFoodNotes(description: string | null | undefined): string | null {
  if (!description) return null;
  const sentences = description.split(/(?<=[.!?])\s+/).filter((sentence) => FOOD.test(sentence));
  const text = sentences.join(' ').trim();
  return text || null;
}

/** "Quito" events wear the city's colors; any other event wears the fiesta default. */
export type FiestaPalette = {
  primary: string;
  primaryContrast: string;
  accent: string;
  accentContrast: string;
  gold: string;
  ink: string;
  paper: string;
  paperRaised: string;
  muted: string;
  win: string;
  lose: string;
};

const QUITO: FiestaPalette = {
  primary: '#C8102E',
  primaryContrast: '#FFFFFF',
  accent: '#0B3D91',
  accentContrast: '#FFFFFF',
  gold: '#F2B705',
  ink: '#1A1410',
  paper: '#FFF8EC',
  paperRaised: '#FFFFFF',
  muted: '#6B5E50',
  win: '#1E7B34',
  lose: '#8A8178',
};

const FIESTA: FiestaPalette = {
  ...QUITO,
  primary: '#7C3AED',
  accent: '#B45309',
};

export function fiestaPalette(title: string, description?: string | null): FiestaPalette {
  return /quito/i.test(`${title} ${description ?? ''}`) ? QUITO : FIESTA;
}

/** Card suits for the 40: decoration only, never information. */
export const SUITS = ['♠', '♥', '♣', '♦'] as const;
