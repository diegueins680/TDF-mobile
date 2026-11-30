import type { PublicTournament, TournamentMatch } from '../src/api/eventTournament';
import { eventFoodNotes, eventProgram, fiestaPalette } from '../src/features/eventTournament/eventProgram';
import { eventReminders } from '../src/features/eventTournament/localAlerts';
import {
  bracketRounds,
  currentRoundKey,
  formatTournamentFee,
  pairJourney,
  resolveFollowedPair,
  roundTitle,
  tournamentAlerts,
} from '../src/features/eventTournament/tournamentModel';
import { notificationResponseTarget } from '../src/navigation/notificationResponses';

const pair = (pairId: number, label: string) => ({ pairId, label });
const match = (over: Partial<TournamentMatch> & Pick<TournamentMatch, 'matchId' | 'round' | 'position'>): TournamentMatch => ({
  thirdPlace: false,
  bye: false,
  ...over,
});

/** Four pairs, two rounds, a third-place match; semifinal 1 played. */
const base = (over: Partial<PublicTournament> = {}): PublicTournament => ({
  eventId: 220,
  title: 'Torneo de 40',
  status: 'drawn',
  registrationOpen: false,
  closedReason: 'drawn',
  feeMinor: 2000,
  currency: 'USD',
  pairsRegistered: 4,
  chicasToWin: 2,
  thirdPlace: true,
  rounds: 2,
  matches: [
    match({ matchId: 1, round: 1, position: 1, tableNumber: 1, pairA: pair(10, 'Los Chullas'), pairB: pair(11, 'Las Quiteñas'), chicasA: 2, chicasB: 1, winnerPairId: 10 }),
    match({ matchId: 2, round: 1, position: 2, tableNumber: 2, pairA: pair(12, 'Ana y Luis'), pairB: pair(13, 'Pepe y Toño') }),
    match({ matchId: 3, round: 2, position: 1, pairA: pair(10, 'Los Chullas') }),
    match({ matchId: 4, round: 2, position: 1, thirdPlace: true, pairA: pair(11, 'Las Quiteñas') }),
  ],
  podium: null,
  ...over,
});

describe('tournament bracket model (EVT-TOURNAMENT-001 on mobile)', () => {
  it('names rounds from the final backwards and places the third-place match before the final', () => {
    expect(roundTitle(4, 4)).toBe('Final');
    expect(roundTitle(3, 4)).toBe('Semifinales');
    expect(roundTitle(2, 4)).toBe('Cuartos de final');
    expect(roundTitle(1, 5)).toBe('Ronda 1');
    expect(bracketRounds(base()).map((round) => round.key)).toEqual(['round-1', 'third-place', 'round-2']);
  });

  it('opens on the first round that still has a match to play', () => {
    expect(currentRoundKey(base())).toBe('round-1');
    const done = base();
    done.matches[1] = { ...done.matches[1], chicasA: 2, chicasB: 0, winnerPairId: 12 };
    expect(currentRoundKey(done)).toBe('third-place');
  });

  it('follows a pair by id, or by its name without accents or case, and refuses an ambiguous name', () => {
    const view = base();
    expect(resolveFollowedPair(view, { label: 'anything', pairId: 12 })?.label).toBe('Ana y Luis');
    expect(resolveFollowedPair(view, { label: '  las QUITENAS ' })?.pairId).toBe(11);
    const twins = base({ matches: [match({ matchId: 9, round: 1, position: 1, pairA: pair(1, 'Los Primos'), pairB: pair(2, 'los primos') })] });
    expect(resolveFollowedPair(twins, { label: 'Los Primos' })).toBeNull();
  });

  it('tells a pair where it stands', () => {
    const view = base();
    expect(pairJourney(base({ status: 'registration', matches: [] }), 10)).toEqual({ state: 'not_drawn' });
    expect(pairJourney(view, 99)).toEqual({ state: 'not_found' });
    const playing = pairJourney(view, 13);
    expect(playing).toMatchObject({ state: 'playing', roundTitle: 'Semifinales', rival: { label: 'Ana y Luis' } });
    expect(pairJourney(view, 10)).toMatchObject({ state: 'waiting_rival', roundTitle: 'Final' });
    expect(pairJourney(view, 11)).toMatchObject({ state: 'waiting_rival', roundTitle: 'Tercer lugar' });
    const finished = base({ status: 'finished', podium: { champion: pair(10, 'Los Chullas'), runnerUp: pair(12, 'Ana y Luis'), third: pair(11, 'Las Quiteñas'), fourth: pair(13, 'Pepe y Toño'), semifinalists: [] } });
    expect(pairJourney(finished, 10)).toEqual({ state: 'finished', place: 1 });
    expect(pairJourney(finished, 13)).toEqual({ state: 'finished', place: 4 });
  });

  it('reports a pair knocked out without a podium as eliminated', () => {
    const view = base({ thirdPlace: false, matches: base().matches.filter((entry) => !entry.thirdPlace) });
    expect(pairJourney(view, 11)).toMatchObject({ state: 'eliminated', roundTitle: 'Semifinales' });
  });

  it('announces nothing on the first reading', () => {
    expect(tournamentAlerts(null, base(), 13, 'Torneo de 40')).toEqual([]);
  });

  it('announces the draw, the followed pair call with its table, its result, the final and the champions', () => {
    const registration = base({ status: 'registration', matches: [] });
    const drawn = base();
    expect(tournamentAlerts(registration, drawn, 13, 'Torneo de 40').map((alert) => alert.id)).toEqual(['draw', 'call-2-2']);

    const tableMoved = base();
    tableMoved.matches[1] = { ...tableMoved.matches[1], tableNumber: 5 };
    const moved = tournamentAlerts(drawn, tableMoved, 13, 'Torneo de 40');
    expect(moved).toEqual([expect.objectContaining({ id: 'call-2-5', title: 'Tu partida: Mesa 5' })]);

    const played = base();
    played.matches[1] = { ...played.matches[1], chicasA: 2, chicasB: 1, winnerPairId: 12 };
    played.matches[2] = { ...played.matches[2], pairB: pair(12, 'Ana y Luis'), tableNumber: 1 };
    played.matches[3] = { ...played.matches[3], pairB: pair(13, 'Pepe y Toño') };
    const news = tournamentAlerts(drawn, played, 13, 'Torneo de 40');
    expect(news.map((alert) => alert.id)).toEqual(['result-2-12', 'final-ready', 'call-4-x']);
    expect(news[0].title).toBe('Partida terminada 1–2');

    const champion = { ...played, status: 'finished' as const, podium: { champion: pair(10, 'Los Chullas'), semifinalists: [] } };
    expect(tournamentAlerts(played, champion, null, 'Torneo de 40')).toEqual([
      expect.objectContaining({ id: 'champion-10', body: 'Los Chullas gana el torneo.' }),
    ]);
  });

  it('announces the semifinals once in a bracket of three or more rounds', () => {
    const quarters = base({
      rounds: 3,
      thirdPlace: false,
      matches: [
        match({ matchId: 1, round: 1, position: 1, pairA: pair(1, 'A'), pairB: pair(2, 'B'), chicasA: 2, chicasB: 0, winnerPairId: 1 }),
        match({ matchId: 5, round: 2, position: 1, pairA: pair(1, 'A') }),
      ],
    });
    const semis = { ...quarters, matches: [quarters.matches[0], { ...quarters.matches[1], pairB: pair(3, 'C') }] };
    expect(tournamentAlerts(quarters, semis, null, 'Torneo').map((alert) => alert.id)).toEqual(['semifinals']);
    expect(tournamentAlerts(semis, semis, null, 'Torneo')).toEqual([]);
  });

  it('formats the fee', () => {
    expect(formatTournamentFee(2000, 'USD')).toBe('$20');
    expect(formatTournamentFee(2050, 'usd')).toBe('$20.50');
    expect(formatTournamentFee(0, 'USD')).toBe('Gratis');
    expect(formatTournamentFee(1500, 'EUR')).toBe('15 EUR');
  });
});

describe('event program from the organizer description', () => {
  const description = 'El Domo Pululahua presenta Quito en lo Alto. 14:00 Recepción con canelazo y Torneo de 40 (inscripciones hasta el 1 de diciembre, $20 por pareja). 15:00 Inicio de la fiesta con Banda de Pueblo. 18:30 DJ SAA. Entrada por persona sin mesa: $20. Tendremos venta de comida (hornado, empanadas) y bebidas (vino, cerveza).';

  it('reads hour slots and stops each at its first sentence', () => {
    expect(eventProgram(description)).toEqual([
      { time: '14:00', text: 'Recepción con canelazo y Torneo de 40 (inscripciones hasta el 1 de diciembre, $20 por pareja)' },
      { time: '15:00', text: 'Inicio de la fiesta con Banda de Pueblo' },
      { time: '18:30', text: 'DJ SAA' },
    ]);
  });

  it('invents no program from a single time or none', () => {
    expect(eventProgram('Puertas 20:00 en el Domo.')).toEqual([]);
    expect(eventProgram(null)).toEqual([]);
  });

  it('extracts the food sentences only', () => {
    expect(eventFoodNotes(description)).toBe('Tendremos venta de comida (hornado, empanadas) y bebidas (vino, cerveza).');
    expect(eventFoodNotes('Solo música.')).toBeNull();
  });

  it('dresses Quito events in the city colors', () => {
    expect(fiestaPalette('Quito en lo Alto').primary).toBe('#C8102E');
    expect(fiestaPalette('Jam de jueves').primary).not.toBe('#C8102E');
  });
});

describe('event reminders and local alert taps', () => {
  it('schedules the eve and the same-day reminder, skipping past ones', () => {
    const start = '2026-12-05T19:00:00Z';
    const early = eventReminders('Quito en lo Alto', start, 'Domo del Pululahua', new Date('2026-11-29T12:00:00Z'));
    expect(early.map((reminder) => [reminder.id, reminder.at.toISOString()])).toEqual([
      ['eve', '2026-12-04T23:00:00.000Z'],
      ['day', '2026-12-05T17:00:00.000Z'],
    ]);
    expect(early[0].body).toContain('en Domo del Pululahua');
    expect(eventReminders('X', start, null, new Date('2026-12-05T10:00:00Z')).map((reminder) => reminder.id)).toEqual(['day']);
    expect(eventReminders('X', start, null, new Date('2026-12-05T18:00:00Z'))).toEqual([]);
    expect(eventReminders('X', 'not a date', null)).toEqual([]);
  });

  it('opens fixed screens for alerts this device raised, never a URL', () => {
    expect(notificationResponseTarget({ localEventId: 220, localKind: 'tournament' })).toBe('/eventos/220?torneo=1');
    expect(notificationResponseTarget({ localEventId: 220, localKind: 'reminder' })).toBe('/tickets');
    expect(notificationResponseTarget({ localEventId: 220, localKind: 'https://evil.example' })).toBeNull();
    expect(notificationResponseTarget({ localEventId: '220/../auth', localKind: 'tournament' })).toBeNull();
    expect(notificationResponseTarget({ localEventId: -3, localKind: 'tournament' })).toBeNull();
  });
});
