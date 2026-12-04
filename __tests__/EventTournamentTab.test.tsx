import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import type { AdminTournament, PublicTournament } from '../src/api/eventTournament';
import { fiestaPalette } from '../src/features/eventTournament/eventProgram';
import { EventExtras, TournamentTab } from '../src/features/eventTournament/TournamentTab';
import type { EventTournamentState } from '../src/features/eventTournament/useEventTournament';
import { pairJourney, resolveFollowedPair } from '../src/features/eventTournament/tournamentModel';

const mockUpdateMatch = jest.fn();
const mockSignUp = jest.fn();
jest.mock('../src/api/eventTournament', () => ({
  ...jest.requireActual('../src/api/eventTournament'),
  EventTournamentAPI: {
    updateMatch: (...args: unknown[]) => mockUpdateMatch(...args),
    signUp: (...args: unknown[]) => mockSignUp(...args),
  },
}));
jest.mock('../src/features/eventTournament/localAlerts', () => ({ alertPermission: jest.fn(async () => 'granted') }));

const palette = fiestaPalette('Quito en lo Alto');

const drawn: PublicTournament = {
  eventId: 220,
  title: 'Torneo de 40',
  status: 'drawn',
  registrationOpen: false,
  closedReason: 'drawn',
  feeMinor: 2000,
  currency: 'USD',
  maxPairs: 16,
  pairsRegistered: 2,
  placesLeft: 14,
  chicasToWin: 2,
  thirdPlace: false,
  rounds: 1,
  prizeText: 'Una botella de vino',
  matches: [{
    matchId: 7, round: 1, position: 1, thirdPlace: false, bye: false, tableNumber: 3,
    pairA: { pairId: 10, label: 'Los Chullas' }, pairB: { pairId: 11, label: 'Las Quiteñas' },
  }],
  podium: null,
};

const makeState = (tournament: PublicTournament, over: Partial<EventTournamentState> = {}): EventTournamentState => {
  const followed = over.followed ?? null;
  const followedPair = resolveFollowedPair(tournament, followed);
  return {
    tournament,
    hasTournament: true,
    isLoading: false,
    isRefreshing: false,
    loadError: false,
    fromSnapshot: false,
    updatedAt: Date.now(),
    refresh: jest.fn(),
    followed,
    followedPair,
    journey: followed ? pairJourney(tournament, followedPair?.pairId ?? null) : null,
    follow: jest.fn(),
    alertsEnabled: false,
    setAlertsEnabled: jest.fn(),
    admin: null,
    applyAdmin: jest.fn(),
    ...over,
  } as EventTournamentState;
};

const renderTab = (state: EventTournamentState) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
    <TournamentTab state={state} palette={palette} timezone="America/Guayaquil" />
  </QueryClientProvider>,
);

beforeEach(() => {
  mockUpdateMatch.mockReset();
  mockSignUp.mockReset();
});

it('shows the live bracket with the table and the followed pair\'s next match', () => {
  renderTab(makeState(drawn, { followed: { label: 'las quitenas' } }));
  expect(screen.getByText('Torneo de 40')).toBeTruthy();
  expect(screen.getByText('🔴 En juego: la llave se actualiza sola')).toBeTruthy();
  expect(screen.getByText('Mesa 3')).toBeTruthy();
  expect(screen.getByTestId('tournamentJourneyTitle').props.children).toBe('¡A jugar! Mesa 3');
  expect(screen.getByText('Final contra Los Chullas')).toBeTruthy();
  expect(screen.getByText('Tu pareja')).toBeTruthy();
  expect(screen.getByText('Una botella de vino')).toBeTruthy();
  expect(screen.queryByTestId('tournamentOrganizerMode')).toBeNull();
});

it('lets a spectator pick a pair from the drawn bracket', () => {
  const state = makeState(drawn);
  renderTab(state);
  fireEvent.press(screen.getByTestId('tournamentFollowStart'));
  fireEvent.changeText(screen.getByTestId('tournamentFollowInput'), 'chul');
  expect(screen.queryByTestId('tournamentFollowPair-11')).toBeNull();
  fireEvent.press(screen.getByTestId('tournamentFollowPair-10'));
  expect(state.follow).toHaveBeenCalledWith({ label: 'Los Chullas', pairId: 10 });
});

it('says plainly when it is showing the last reading without signal', () => {
  renderTab(makeState(drawn, { fromSnapshot: true, updatedAt: Date.now() - 5 * 60_000 }));
  expect(screen.getByText('Sin conexión. Mostrando lo último que vimos (hace 5 min).')).toBeTruthy();
});

it('lets the organizer record a result: tap the winner, set the loser\'s chicas, save', async () => {
  const admin = { ...drawn, enabled: true } as unknown as AdminTournament;
  const saved = { ...admin, status: 'finished' } as AdminTournament;
  mockUpdateMatch.mockResolvedValue(saved);
  const state = makeState(drawn, { admin });
  renderTab(state);

  fireEvent(screen.getByTestId('tournamentOrganizerMode'), 'valueChange', true);
  fireEvent.press(screen.getByTestId('tournamentEditMatch-7'));
  fireEvent.press(screen.getByTestId('resultWinner-B'));
  fireEvent.press(screen.getByTestId('resultLoserChicas-up'));
  fireEvent.press(screen.getByTestId('resultLoserChicas-up'));
  expect(screen.getByTestId('resultLoserChicas-value').props.children).toBe(1);
  await act(async () => {
    fireEvent.press(screen.getByTestId('resultSave'));
  });

  await waitFor(() => expect(state.applyAdmin).toHaveBeenCalledWith(saved));
  expect(mockUpdateMatch).toHaveBeenCalledTimes(1);
  expect(mockUpdateMatch).toHaveBeenCalledWith(220, 7, { action: 'result', chicasA: 1, chicasB: 2 });
});

it('shows the server refusal in Spanish when a result conflicts', async () => {
  const admin = { ...drawn, enabled: true } as unknown as AdminTournament;
  mockUpdateMatch.mockRejectedValue(new Error('tournament_state_conflict: The next match already has a result'));
  renderTab(makeState(drawn, { admin }));
  fireEvent(screen.getByTestId('tournamentOrganizerMode'), 'valueChange', true);
  fireEvent.press(screen.getByTestId('tournamentEditMatch-7'));
  fireEvent.press(screen.getByTestId('resultWinner-A'));
  await act(async () => {
    fireEvent.press(screen.getByTestId('resultSave'));
  });
  expect(await screen.findByText('La llave cambió mientras tanto. Actualiza y vuelve a intentarlo.')).toBeTruthy();
});

it('signs a pair up without an account and follows it', async () => {
  const open: PublicTournament = { ...drawn, status: 'registration', registrationOpen: true, closedReason: null, matches: [], registrationDeadline: '2026-12-02T04:59:00Z' };
  mockSignUp.mockResolvedValue({ code: 'T-ABCD1234', label: 'Los Chullas', title: 'Torneo de 40', paymentStatus: 'pending', feeMinor: 2000, currency: 'USD' });
  const state = makeState(open);
  renderTab(state);

  fireEvent.press(screen.getByTestId('signupSubmit'));
  expect(screen.getByText('Escribe el nombre completo de las dos personas.')).toBeTruthy();

  fireEvent.changeText(screen.getByTestId('signupPlayer1'), 'Ana Pérez');
  fireEvent.changeText(screen.getByTestId('signupPlayer2'), 'Luis Mora');
  fireEvent.changeText(screen.getByTestId('signupPairName'), 'Los Chullas');
  fireEvent.changeText(screen.getByTestId('signupPhone'), '0991234567');
  fireEvent(screen.getByTestId('signupTerms'), 'valueChange', true);
  await act(async () => {
    fireEvent.press(screen.getByTestId('signupSubmit'));
  });

  expect(mockSignUp).toHaveBeenCalledWith(220, {
    player1Name: 'Ana Pérez',
    player2Name: 'Luis Mora',
    pairName: 'Los Chullas',
    contactPhone: '0991234567',
    contactEmail: undefined,
    termsAccepted: true,
  });
  expect(await screen.findByText('T-ABCD1234')).toBeTruthy();
  expect(state.follow).toHaveBeenCalledWith({ label: 'Los Chullas', code: 'T-ABCD1234' });
});

it('offers a published tournament inside event extras and opens shared tournament links', () => {
  const extras = (initiallyExpanded: boolean, state = makeState(drawn)) => (
    <QueryClientProvider client={new QueryClient()}>
      <EventExtras initiallyExpanded={initiallyExpanded} state={state} palette={palette} />
    </QueryClientProvider>
  );
  const view = render(extras(false));
  expect(screen.getByRole('header', { name: 'Extras del evento' })).toBeTruthy();
  expect(screen.queryByText('Mesa 3')).toBeNull();
  fireEvent.press(screen.getByRole('button', { name: drawn.title }));
  expect(screen.getByText('Mesa 3')).toBeTruthy();
  view.unmount();
  const shared = render(extras(true));
  expect(screen.getByText('Mesa 3')).toBeTruthy();
  shared.rerender(extras(true, makeState(drawn, { tournament: null, hasTournament: false })));
  expect(screen.queryByText('Extras del evento')).toBeNull();
});
