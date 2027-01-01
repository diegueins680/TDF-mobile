// Names for the kinds of entries in the public directory. The API
// identifies them in English ("profile", "classified", "event", "venue").
// Spanish is the default; pass an English locale ('en', 'en-US') for English.
const KIND_LABELS: Record<'es' | 'en', Record<string, string>> = {
  es: {
    profile: 'Perfil',
    classified: 'Clasificado',
    event: 'Evento',
    venue: 'Lugar',
  },
  en: {
    profile: 'Profile',
    classified: 'Listing',
    event: 'Event',
    venue: 'Venue',
  },
};

const labelLanguage = (locale?: string | null): 'es' | 'en' =>
  locale?.trim().toLowerCase().startsWith('en') ? 'en' : 'es';

export const directoryKindLabel = (kind: string | null | undefined, locale?: string | null): string => {
  const language = labelLanguage(locale);
  return KIND_LABELS[language][(kind ?? '').trim().toLowerCase()] ?? (language === 'en' ? 'Result' : 'Resultado');
};

export const directoryResultCountLabel = (total: number, locale?: string | null): string => {
  if (labelLanguage(locale) === 'en') return total === 1 ? '1 result' : `${total} results`;
  return total === 1 ? '1 resultado' : `${total} resultados`;
};
