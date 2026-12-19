// Spanish names for the kinds of entries in the public directory. The API
// identifies them in English ("profile", "classified", "event", "venue").
const KIND_LABELS: Record<string, string> = {
  profile: 'Perfil',
  classified: 'Clasificado',
  event: 'Evento',
  venue: 'Lugar',
};

export const directoryKindLabel = (kind: string | null | undefined): string =>
  KIND_LABELS[(kind ?? '').trim().toLowerCase()] ?? 'Resultado';

export const directoryResultCountLabel = (total: number): string =>
  total === 1 ? '1 resultado' : `${total} resultados`;
