import { get, patch, post } from './client';

/**
 * EVT-TOURNAMENT-001: an event's pairs tournament (for example a "Torneo de
 * 40"). The public types carry pair labels only; contact data exists solely
 * in the organizer types. These shapes mirror the web client in the parent
 * repository (`tdf-hq-ui/src/api/eventTournament.ts`).
 */
export type TournamentStatus = 'registration' | 'drawn' | 'finished';
export type TournamentClosedReason = 'drawn' | 'disabled' | 'deadline' | 'full';

export interface TournamentPairLabel {
  pairId: number;
  label: string;
}

export interface TournamentMatch {
  matchId: number;
  round: number;
  position: number;
  thirdPlace: boolean;
  bye: boolean;
  tableNumber?: number | null;
  pairA?: TournamentPairLabel | null;
  pairB?: TournamentPairLabel | null;
  chicasA?: number | null;
  chicasB?: number | null;
  pointsA?: number | null;
  pointsB?: number | null;
  winnerPairId?: number | null;
  playedAt?: string | null;
}

export interface TournamentPodium {
  champion?: TournamentPairLabel | null;
  runnerUp?: TournamentPairLabel | null;
  third?: TournamentPairLabel | null;
  fourth?: TournamentPairLabel | null;
  semifinalists: TournamentPairLabel[];
}

export interface PublicTournament {
  eventId: number;
  title: string;
  status: TournamentStatus;
  registrationOpen: boolean;
  closedReason?: TournamentClosedReason | null;
  registrationDeadline?: string | null;
  feeMinor: number;
  currency: string;
  maxPairs?: number | null;
  pairsRegistered: number;
  placesLeft?: number | null;
  chicasToWin: number;
  rulesText?: string | null;
  prizeText?: string | null;
  thirdPlace: boolean;
  rounds: number;
  matches: TournamentMatch[];
  podium?: TournamentPodium | null;
}

export interface TournamentSignupRequest {
  pairName?: string;
  player1Name: string;
  player2Name: string;
  contactPhone: string;
  contactEmail?: string;
  termsAccepted: boolean;
}

export interface TournamentSignupResponse {
  code: string;
  label: string;
  title: string;
  paymentStatus: 'pending' | 'paid';
  feeMinor: number;
  currency: string;
}

/** The organizer view. Mobile reads the bracket and writes results and tables. */
export interface AdminTournament {
  eventId: number;
  enabled: boolean;
  title: string;
  status: TournamentStatus;
  chicasToWin: number;
  thirdPlace: boolean;
  rounds: number;
  matches: TournamentMatch[];
  podium?: TournamentPodium | null;
}

export type TournamentMatchUpdate =
  | { action: 'result'; chicasA: number; chicasB: number; pointsA?: number; pointsB?: number }
  | { action: 'clear_result' }
  | { action: 'table'; tableNumber?: number };

const requireEventId = (eventId: number): number => {
  if (!Number.isSafeInteger(eventId) || eventId <= 0) {
    throw new Error('eventId must be a positive integer.');
  }
  return eventId;
};

const publicBase = (eventId: number): string => `/public/events/${requireEventId(eventId)}/tournament`;
const adminBase = (eventId: number): string => `/social-events/events/${requireEventId(eventId)}/tournament`;

/** Optional text fields are omitted, not sent blank or null. */
const compact = <T extends object>(value: T): T =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== null && entry !== ''),
  ) as T;

/** A public event in the directory search, as the home banner needs it. */
export interface UpcomingPublicEvent {
  id: string;
  title: string;
  summary?: string | null;
  imageUrl?: string | null;
  effectiveAt?: string | null;
}

export const EventTournamentAPI = {
  /** Public events starting in the window, for the home banner. */
  upcomingPublicEvents: async (dateFrom: string, dateTo: string): Promise<UpcomingPublicEvent[]> => {
    const query = new URLSearchParams({ entityType: 'event', dateFrom, dateTo, limit: '20' });
    return (await get<{ items?: UpcomingPublicEvent[] }>(`/directory/search?${query.toString()}`)).items ?? [];
  },
  getPublic: async (eventId: number): Promise<PublicTournament | null> =>
    (await get<{ tournament?: PublicTournament | null }>(publicBase(eventId))).tournament ?? null,
  signUp: (eventId: number, payload: TournamentSignupRequest) =>
    post<TournamentSignupResponse>(`${publicBase(eventId)}/registrations`, compact(payload)),
  getAdmin: async (eventId: number): Promise<AdminTournament | null> =>
    (await get<{ tournament?: AdminTournament | null }>(adminBase(eventId))).tournament ?? null,
  updateMatch: (eventId: number, matchId: number, update: TournamentMatchUpdate) =>
    patch<AdminTournament>(`${adminBase(eventId)}/matches/${matchId}`, compact(update)),
};

/** The stable code at the start of a refusal body, e.g. `tournament_full`. */
export const tournamentErrorCode = (message: string): string | null =>
  /(tournament_[a-z_]+)/.exec(message)?.[1] ?? null;

export const tournamentPublicQueryKey = (eventId: number) => ['event-tournament-public', eventId] as const;
export const tournamentAdminQueryKey = (eventId: number) => ['event-tournament-admin', eventId] as const;
