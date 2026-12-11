import type {
  PublicTournament,
  TournamentMatch,
  TournamentPairLabel,
} from '../../api/eventTournament';

/** The bracket fields shared by the public and the organizer views. */
export type BracketView = Pick<PublicTournament, 'status' | 'rounds' | 'matches' | 'podium'>;

export type BracketRound = {
  key: string;
  title: string;
  shortTitle: string;
  matches: TournamentMatch[];
};

export type MatchPhase = 'bye' | 'waiting' | 'ready' | 'played';

/** A pair the user follows on this device. `pairId` is unknown until the draw. */
export type FollowedPair = {
  label: string;
  pairId?: number;
  code?: string;
};

export type PairJourney =
  | { state: 'not_drawn' }
  | { state: 'not_found' }
  | { state: 'playing'; match: TournamentMatch; rival: TournamentPairLabel; roundTitle: string }
  | { state: 'waiting_rival'; match: TournamentMatch; roundTitle: string }
  | { state: 'eliminated'; match: TournamentMatch; roundTitle: string }
  | { state: 'finished'; place: 1 | 2 | 3 | 4 };

export type TournamentAlert = { id: string; title: string; body: string };

export const roundTitle = (round: number, rounds: number): string => {
  const fromEnd = rounds - round;
  if (fromEnd === 0) return 'Final';
  if (fromEnd === 1) return 'Semifinales';
  if (fromEnd === 2) return 'Cuartos de final';
  if (fromEnd === 3) return 'Octavos de final';
  return `Ronda ${round}`;
};

const roundShortTitle = (round: number, rounds: number): string => {
  const fromEnd = rounds - round;
  if (fromEnd === 0) return 'Final';
  if (fromEnd === 1) return 'Semis';
  if (fromEnd === 2) return 'Cuartos';
  if (fromEnd === 3) return 'Octavos';
  return `Ronda ${round}`;
};

const byPosition = (left: TournamentMatch, right: TournamentMatch) => left.position - right.position;

/** Rounds in playing order; the third-place match is its own last-but-one group. */
export function bracketRounds(view: BracketView): BracketRound[] {
  const main = view.matches.filter((match) => !match.thirdPlace);
  const rounds: BracketRound[] = [];
  for (let round = 1; round <= view.rounds; round += 1) {
    const matches = main.filter((match) => match.round === round).sort(byPosition);
    if (matches.length === 0) continue;
    rounds.push({
      key: `round-${round}`,
      title: roundTitle(round, view.rounds),
      shortTitle: roundShortTitle(round, view.rounds),
      matches,
    });
  }
  const third = view.matches.filter((match) => match.thirdPlace).sort(byPosition);
  if (third.length > 0) {
    const final = rounds.pop();
    rounds.push({ key: 'third-place', title: 'Tercer lugar', shortTitle: '3.er lugar', matches: third });
    if (final) rounds.push(final);
  }
  return rounds;
}

export function matchPhase(match: TournamentMatch): MatchPhase {
  if (match.bye) return 'bye';
  if (typeof match.winnerPairId === 'number') return 'played';
  return match.pairA && match.pairB ? 'ready' : 'waiting';
}

/** The round a spectator should see first: the earliest one with a match still to play. */
export function currentRoundKey(view: BracketView): string | null {
  const rounds = bracketRounds(view);
  const open = rounds.find((round) => round.matches.some((match) => {
    const phase = matchPhase(match);
    return phase === 'ready' || phase === 'waiting';
  }));
  return (open ?? rounds[rounds.length - 1])?.key ?? null;
}

export const normalizePairLabel = (label: string): string =>
  label.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es');

/** Every pair in the draw, once, in alphabetical order. */
export function bracketPairs(view: BracketView): TournamentPairLabel[] {
  const pairs = new Map<number, TournamentPairLabel>();
  for (const match of view.matches) {
    for (const pair of [match.pairA, match.pairB]) {
      if (pair && !pairs.has(pair.pairId)) pairs.set(pair.pairId, pair);
    }
  }
  return [...pairs.values()].sort((left, right) => left.label.localeCompare(right.label, 'es'));
}

/** Resolves the followed pair in the drawn bracket by its id, or else by its name. */
export function resolveFollowedPair(view: BracketView, followed: FollowedPair | null): TournamentPairLabel | null {
  if (!followed) return null;
  const pairs = bracketPairs(view);
  if (typeof followed.pairId === 'number') {
    const byId = pairs.find((pair) => pair.pairId === followed.pairId);
    if (byId) return byId;
  }
  const wanted = normalizePairLabel(followed.label);
  if (!wanted) return null;
  const matches = pairs.filter((pair) => normalizePairLabel(pair.label) === wanted);
  return matches.length === 1 ? matches[0] : null;
}

const involves = (match: TournamentMatch, pairId: number): boolean =>
  match.pairA?.pairId === pairId || match.pairB?.pairId === pairId;

const matchTitle = (view: BracketView, match: TournamentMatch): string =>
  match.thirdPlace ? 'Tercer lugar' : roundTitle(match.round, view.rounds);

export function pairJourney(view: BracketView, pairId: number | null): PairJourney {
  if (view.status === 'registration' || view.matches.length === 0) return { state: 'not_drawn' };
  if (pairId === null) return { state: 'not_found' };
  const podium = view.podium;
  if (podium?.champion?.pairId === pairId) return { state: 'finished', place: 1 };
  if (podium?.runnerUp?.pairId === pairId) return { state: 'finished', place: 2 };
  if (podium?.third?.pairId === pairId) return { state: 'finished', place: 3 };
  if (podium?.fourth?.pairId === pairId) return { state: 'finished', place: 4 };

  const own = view.matches
    .filter((match) => involves(match, pairId))
    .sort((left, right) => Number(left.thirdPlace) - Number(right.thirdPlace) || left.round - right.round);
  if (own.length === 0) return { state: 'not_found' };

  const pending = own.find((match) => !match.bye && typeof match.winnerPairId !== 'number');
  if (pending) {
    const rival = pending.pairA?.pairId === pairId ? pending.pairB : pending.pairA;
    const title = matchTitle(view, pending);
    return rival
      ? { state: 'playing', match: pending, rival, roundTitle: title }
      : { state: 'waiting_rival', match: pending, roundTitle: title };
  }

  const last = own[own.length - 1];
  const lost = own.filter((match) => !match.bye && typeof match.winnerPairId === 'number' && match.winnerPairId !== pairId);
  if (lost.length > 0) {
    const defeat = lost[lost.length - 1];
    return { state: 'eliminated', match: defeat, roundTitle: matchTitle(view, defeat) };
  }
  // Won (or had a bye in) every match it appears in; the next match has not
  // been filled in yet.
  return { state: 'waiting_rival', match: last, roundTitle: matchTitle(view, last) };
}

const tableText = (match: TournamentMatch): string =>
  typeof match.tableNumber === 'number' ? `Mesa ${match.tableNumber}` : 'Mesa por asignar';

const scoreText = (match: TournamentMatch, pairId: number): string => {
  const mine = match.pairA?.pairId === pairId ? match.chicasA : match.chicasB;
  const theirs = match.pairA?.pairId === pairId ? match.chicasB : match.chicasA;
  return typeof mine === 'number' && typeof theirs === 'number' ? ` ${mine}–${theirs}` : '';
};

/**
 * The news between two readings of the bracket. Each alert id is stable, so a
 * device that already showed it does not show it again. `previous` is null on
 * the first reading, which announces nothing: the user is looking at it.
 */
export function tournamentAlerts(
  previous: BracketView | null,
  next: BracketView,
  followedPairId: number | null,
  tournamentTitle: string,
): TournamentAlert[] {
  if (!previous) return [];
  const alerts: TournamentAlert[] = [];
  const before = new Map(previous.matches.map((match) => [match.matchId, match]));

  if (previous.status === 'registration' && next.status !== 'registration') {
    alerts.push({
      id: 'draw',
      title: `${tournamentTitle}: ya hay sorteo`,
      body: 'Mira la llave y busca tu mesa.',
    });
  }

  for (const match of next.matches) {
    if (match.bye) continue;
    const old = before.get(match.matchId);
    const wasReady = old ? matchPhase(old) !== 'waiting' : false;
    const wasPlayed = old ? matchPhase(old) === 'played' : false;
    const phase = matchPhase(match);
    const title = matchTitle(next, match);
    const mine = followedPairId !== null && involves(match, followedPairId);

    if (mine && phase === 'ready' && (!wasReady || old?.tableNumber !== match.tableNumber)) {
      const rival = match.pairA?.pairId === followedPairId ? match.pairB : match.pairA;
      alerts.push({
        id: `call-${match.matchId}-${match.tableNumber ?? 'x'}`,
        title: `Tu partida: ${tableText(match)}`,
        body: `${title} contra ${rival?.label ?? 'tu rival'}.`,
      });
    }
    if (mine && phase === 'played' && !wasPlayed && followedPairId !== null) {
      const won = match.winnerPairId === followedPairId;
      alerts.push({
        id: `result-${match.matchId}-${match.winnerPairId}`,
        title: won ? `¡Ganaron!${scoreText(match, followedPairId)}` : `Partida terminada${scoreText(match, followedPairId)}`,
        body: won
          ? (match.thirdPlace ? 'Tercer lugar para tu pareja.' : `${title} superada. Atentos a la siguiente mesa.`)
          : `${title}: hasta aquí llegó tu pareja. ¡Gracias por jugar!`,
      });
    }
    if (!mine && !match.thirdPlace && phase === 'ready' && !wasReady) {
      const fromEnd = next.rounds - match.round;
      if (fromEnd === 0) {
        alerts.push({
          id: 'final-ready',
          title: `${tournamentTitle}: empieza la final`,
          body: `${match.pairA?.label} contra ${match.pairB?.label}. ${tableText(match)}.`,
        });
      }
    }
  }

  const semisBefore = previous.matches.some((match) => !match.thirdPlace && previous.rounds - match.round === 1 && matchPhase(match) !== 'waiting');
  const semisNow = next.matches.some((match) => !match.thirdPlace && next.rounds - match.round === 1 && matchPhase(match) !== 'waiting');
  if (next.rounds >= 3 && semisNow && !semisBefore) {
    alerts.push({ id: 'semifinals', title: `${tournamentTitle}: semifinales`, body: 'Quedan cuatro parejas.' });
  }

  if (next.podium?.champion && !previous.podium?.champion) {
    alerts.push({
      id: `champion-${next.podium.champion.pairId}`,
      title: `${tournamentTitle}: ¡hay campeones!`,
      body: `${next.podium.champion.label} gana el torneo.`,
    });
  }
  return alerts;
}

export const formatTournamentFee = (feeMinor: number, currency: string): string => {
  if (feeMinor <= 0) return 'Gratis';
  const amount = feeMinor / 100;
  const digits = Number.isInteger(amount) ? 0 : 2;
  const number = amount.toFixed(digits);
  return currency.toUpperCase() === 'USD' ? `$${number}` : `${number} ${currency.toUpperCase()}`;
};
