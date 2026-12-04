import { tournamentErrorCode } from '../../api/eventTournament';

/** Spanish text for each stable refusal code of the tournament API. */
const MESSAGES: Record<string, string> = {
  tournament_duplicate_pair: 'Esta pareja ya está inscrita.',
  tournament_full: 'Ya no quedan cupos en el torneo.',
  tournament_invalid_input: 'Revisa los datos e inténtalo otra vez.',
  tournament_match_not_found: 'Esa partida ya no existe. Actualiza la llave.',
  tournament_not_found: 'Este evento ya no tiene torneo.',
  tournament_pair_not_found: 'Esa pareja ya no está en el torneo.',
  tournament_rate_limited: 'Demasiados intentos. Espera un momento y vuelve a probar.',
  tournament_registration_closed: 'Las inscripciones ya cerraron.',
  tournament_state_conflict: 'La llave cambió mientras tanto. Actualiza y vuelve a intentarlo.',
  tournament_terms_required: 'Acepta las condiciones del torneo para inscribirte.',
};

export function tournamentErrorMessage(message: string): string {
  const code = tournamentErrorCode(message);
  if (code && MESSAGES[code]) return MESSAGES[code];
  return message || 'No pudimos guardar. Inténtalo otra vez.';
}

export const closedReasonText = (reason: string | null | undefined): string => {
  switch (reason) {
    case 'drawn': return 'Ya se hizo el sorteo.';
    case 'deadline': return 'Las inscripciones cerraron.';
    case 'full': return 'Cupos llenos.';
    case 'disabled': return 'Inscripciones cerradas.';
    default: return 'Inscripciones cerradas.';
  }
};
