import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import type { TournamentMatch, TournamentPodium, TournamentSignupResponse } from '../../api/eventTournament';
import { alertPermission } from './localAlerts';
import { MatchResultSheet } from './MatchResultSheet';
import { SUITS, type FiestaPalette } from './eventProgram';
import { closedReasonText } from './tournamentCopy';
import { bracketPairs, formatTournamentFee, type PairJourney } from './tournamentModel';
import { TournamentBracket } from './TournamentBracket';
import { TournamentSignup } from './TournamentSignup';
import type { EventTournamentState } from './useEventTournament';

type Props = {
  state: EventTournamentState;
  palette: FiestaPalette;
  timezone?: string | null;
};

const formatDeadline = (iso: string, timezone?: string | null): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('es-EC', {
    weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
    ...(timezone ? { timeZone: timezone } : {}),
  });
};

const ago = (timestamp: number | null): string => {
  if (!timestamp) return '';
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'hace un momento';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  return new Date(timestamp).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });
};

export function EventExtras({ initiallyExpanded, ...props }: Props & { initiallyExpanded: boolean }) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  if (!props.state.tournament) return null;
  return (
    <View style={styles.wrapper}>
      <Text accessibilityRole="header" style={styles.extrasHeading}>Extras del evento</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={props.state.tournament.title} accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)} style={[styles.extraButton, { backgroundColor: props.palette.paperRaised }]}>
        <Text style={[styles.body, { color: props.palette.ink }]}>{props.state.tournament.title}</Text>
        <Text accessibilityElementsHidden importantForAccessibility="no" style={{ color: props.palette.ink }}>{expanded ? '−' : '+'}</Text>
      </Pressable>
      {expanded && <TournamentTab {...props} />}
    </View>
  );
}

export function TournamentTab({ state, palette, timezone }: Props) {
  const { tournament } = state;
  const [editing, setEditing] = useState<TournamentMatch | null>(null);
  const [organizerMode, setOrganizerMode] = useState(false);
  const [registration, setRegistration] = useState<TournamentSignupResponse | null>(null);

  if (state.isLoading && !tournament) {
    return <ActivityIndicator style={styles.loading} color={palette.primary} accessibilityLabel="Cargando torneo" />;
  }
  if (!tournament) {
    return (
      <View style={[styles.card, { backgroundColor: palette.paperRaised }]}>
        <Text style={[styles.body, { color: palette.ink }]}>
          {state.loadError ? 'No pudimos cargar el torneo. Revisa tu conexión.' : 'Este evento no tiene torneo.'}
        </Text>
        {state.loadError ? <Button label="Reintentar" onPress={() => void state.refresh()} palette={palette} /> : null}
      </View>
    );
  }

  const drawn = tournament.status !== 'registration' && tournament.matches.length > 0;
  const bracketSource = organizerMode && state.admin ? state.admin : tournament;
  const placesTotal = tournament.maxPairs ?? null;

  return (
    <View style={styles.wrapper}>
      <View style={[styles.hero, { backgroundColor: palette.primary }]}>
        <Text style={[styles.suits, { color: palette.gold }]}>{SUITS.join('  ')}</Text>
        <Text accessibilityRole="header" style={[styles.heroTitle, { color: palette.primaryContrast }]}>{tournament.title}</Text>
        <View style={styles.statRow}>
          <Stat value={String(tournament.pairsRegistered)} label={tournament.pairsRegistered === 1 ? 'pareja' : 'parejas'} palette={palette} />
          {placesTotal !== null ? <Stat value={String(tournament.placesLeft ?? 0)} label="cupos" palette={palette} /> : null}
          <Stat value={formatTournamentFee(tournament.feeMinor, tournament.currency)} label="por pareja" palette={palette} />
          <Stat value={String(tournament.chicasToWin)} label="chicas para ganar" palette={palette} />
        </View>
        {placesTotal ? (
          <View style={styles.progressTrack} accessible accessibilityLabel={`${tournament.pairsRegistered} de ${placesTotal} parejas`}>
            <View style={[styles.progressFill, { backgroundColor: palette.gold, width: `${Math.min(100, (tournament.pairsRegistered / placesTotal) * 100)}%` }]} />
          </View>
        ) : null}
        <Text style={[styles.heroNote, { color: palette.primaryContrast }]}>
          {tournament.status === 'finished' ? '🏁 Torneo terminado'
            : drawn ? '🔴 En juego: la llave se actualiza sola'
            : tournament.registrationOpen
              ? `Inscripciones abiertas${tournament.registrationDeadline ? ` hasta el ${formatDeadline(tournament.registrationDeadline, timezone)}` : ''}`
              : closedReasonText(tournament.closedReason)}
        </Text>
      </View>

      <Text style={[styles.updated, { color: state.fromSnapshot ? palette.primary : palette.muted }]} accessibilityLiveRegion="polite">
        {state.fromSnapshot
          ? `Sin conexión. Mostrando lo último que vimos (${ago(state.updatedAt)}).`
          : state.updatedAt ? `Actualizado ${ago(state.updatedAt)}${state.isRefreshing ? ' · actualizando…' : ''}` : ''}
      </Text>

      {tournament.podium?.champion ? <Podium podium={tournament.podium} palette={palette} /> : null}

      <FollowCard state={state} palette={palette} drawn={drawn} />

      <AlertSwitch state={state} palette={palette} />

      {registration ? (
        <View style={[styles.card, { backgroundColor: palette.paperRaised, borderColor: palette.win, borderWidth: 3 }]}>
          <Text style={[styles.cardTitle, { color: palette.win }]}>✓ ¡Listo, están inscritos!</Text>
          <Text style={[styles.body, { color: palette.ink }]}>{registration.label}</Text>
          <Text style={[styles.code, { color: palette.ink }]} selectable>{registration.code}</Text>
          <Text style={[styles.body, { color: palette.muted }]}>
            Guarda este código. Pago pendiente: {formatTournamentFee(registration.feeMinor, registration.currency)} al organizador.
          </Text>
        </View>
      ) : tournament.registrationOpen ? (
        <TournamentSignup
          tournament={tournament}
          palette={palette}
          onRegistered={(result) => {
            setRegistration(result);
            state.follow({ label: result.label, code: result.code });
          }}
        />
      ) : null}

      {drawn ? (
        <View style={styles.wrapper}>
          {state.admin ? (
            <View style={[styles.organizerRow, { backgroundColor: palette.paperRaised }]}>
              <Text style={[styles.body, { color: palette.ink, flex: 1, fontWeight: '800' }]}>Modo organizador: anotar resultados y mesas</Text>
              <Switch testID="tournamentOrganizerMode" value={organizerMode} onValueChange={setOrganizerMode} accessibilityLabel="Modo organizador" />
            </View>
          ) : null}
          <TournamentBracket
            view={bracketSource}
            chicasToWin={tournament.chicasToWin}
            palette={palette}
            followedPairId={state.followedPair?.pairId ?? null}
            onEditMatch={organizerMode && state.admin ? setEditing : undefined}
          />
        </View>
      ) : (
        <View style={[styles.card, { backgroundColor: palette.paperRaised }]}>
          <Text style={[styles.cardTitle, { color: palette.ink }]}>🃏 La llave aparece aquí</Text>
          <Text style={[styles.body, { color: palette.muted }]}>Cuando el organizador haga el sorteo verás cada ronda, las mesas y los resultados.</Text>
        </View>
      )}

      {tournament.prizeText || tournament.rulesText ? (
        <View style={[styles.card, { backgroundColor: palette.paperRaised }]}>
          {tournament.prizeText ? (
            <>
              <Text style={[styles.cardTitle, { color: palette.ink }]}>🏆 Premios</Text>
              <Text style={[styles.body, { color: palette.ink }]}>{tournament.prizeText}</Text>
            </>
          ) : null}
          {tournament.rulesText ? (
            <>
              <Text style={[styles.cardTitle, { color: palette.ink }]}>📜 Reglas</Text>
              <Text style={[styles.body, { color: palette.ink }]}>{tournament.rulesText}</Text>
            </>
          ) : null}
        </View>
      ) : null}

      <MatchResultSheet
        eventId={tournament.eventId}
        match={editing}
        chicasToWin={tournament.chicasToWin}
        palette={palette}
        onClose={() => setEditing(null)}
        onSaved={state.applyAdmin}
      />
    </View>
  );
}

function Stat({ value, label, palette }: { value: string; label: string; palette: FiestaPalette }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, { color: palette.primaryContrast }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: palette.primaryContrast }]}>{label}</Text>
    </View>
  );
}

function Button({ label, onPress, palette, testID }: { label: string; onPress: () => void; palette: FiestaPalette; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button" style={[styles.button, { backgroundColor: palette.accent }]}>
      <Text style={[styles.buttonText, { color: palette.accentContrast }]}>{label}</Text>
    </Pressable>
  );
}

const journeyView = (journey: PairJourney | null, palette: FiestaPalette): { icon: string; title: string; body: string; color: string } | null => {
  if (!journey) return null;
  switch (journey.state) {
    case 'not_drawn':
      return { icon: '⏳', title: 'Esperando el sorteo', body: 'Te avisamos la mesa apenas se arme la llave.', color: palette.accent };
    case 'not_found':
      return { icon: '🔎', title: 'No la encontramos en la llave', body: 'Elige tu pareja de la lista.', color: palette.muted };
    case 'playing':
      return {
        icon: '🃏',
        title: typeof journey.match.tableNumber === 'number' ? `¡A jugar! Mesa ${journey.match.tableNumber}` : '¡A jugar! Mesa por asignar',
        body: `${journey.roundTitle} contra ${journey.rival.label}`,
        color: palette.primary,
      };
    case 'waiting_rival':
      return { icon: '⏳', title: 'Siguen en carrera', body: `${journey.roundTitle}: esperando al rival.`, color: palette.win };
    case 'eliminated':
      return { icon: '👏', title: 'Hasta aquí llegaron', body: `${journey.roundTitle}. ¡Gracias por jugar!`, color: palette.muted };
    case 'finished':
      return {
        icon: journey.place === 1 ? '🥇' : journey.place === 2 ? '🥈' : journey.place === 3 ? '🥉' : '🎖️',
        title: journey.place === 1 ? '¡Campeones!' : `${journey.place}.º lugar`,
        body: 'Gran torneo.',
        color: palette.win,
      };
    default:
      return null;
  }
};

function FollowCard({ state, palette, drawn }: { state: EventTournamentState; palette: FiestaPalette; drawn: boolean }) {
  const [choosing, setChoosing] = useState(false);
  const [typed, setTyped] = useState('');
  const pairs = useMemo(() => (state.tournament && drawn ? bracketPairs(state.tournament) : []), [drawn, state.tournament]);
  const filtered = typed.trim()
    ? pairs.filter((pair) => pair.label.toLocaleLowerCase('es').includes(typed.trim().toLocaleLowerCase('es')))
    : pairs;
  const view = journeyView(state.journey, palette);

  if (state.followed && !choosing) {
    return (
      <View testID="tournamentFollowCard" style={[styles.card, { backgroundColor: palette.paperRaised, borderColor: view?.color ?? palette.gold, borderWidth: 3 }]}>
        <Text style={[styles.kicker, { color: palette.muted }]}>Sigues a</Text>
        <Text style={[styles.cardTitle, { color: palette.ink }]}>{state.followedPair?.label ?? state.followed.label}</Text>
        {view ? (
          <View style={styles.journey}>
            <Text style={styles.journeyIcon}>{view.icon}</Text>
            <View style={{ flex: 1 }}>
              <Text testID="tournamentJourneyTitle" style={[styles.journeyTitle, { color: view.color }]}>{view.title}</Text>
              <Text style={[styles.body, { color: palette.ink }]}>{view.body}</Text>
            </View>
          </View>
        ) : null}
        <Pressable onPress={() => setChoosing(true)} accessibilityRole="button" style={styles.link}>
          <Text style={[styles.linkText, { color: palette.accent }]}>Cambiar de pareja</Text>
        </Pressable>
      </View>
    );
  }

  if (!choosing) {
    return (
      <Pressable
        testID="tournamentFollowStart"
        onPress={() => setChoosing(true)}
        accessibilityRole="button"
        style={[styles.followStart, { backgroundColor: palette.gold }]}
      >
        <Text style={[styles.followStartText, { color: palette.ink }]}>⭐ Seguir a mi pareja</Text>
      </Pressable>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: palette.paperRaised }]}>
      <Text style={[styles.cardTitle, { color: palette.ink }]}>¿Qué pareja sigues?</Text>
      <TextInput
        testID="tournamentFollowInput"
        value={typed}
        onChangeText={setTyped}
        placeholder={drawn ? 'Busca por nombre' : 'Nombre de la pareja'}
        placeholderTextColor={palette.muted}
        accessibilityLabel="Nombre de la pareja"
        style={[styles.input, { borderColor: palette.muted, color: palette.ink }]}
      />
      {drawn ? filtered.slice(0, 30).map((pair) => (
        <Pressable
          key={pair.pairId}
          testID={`tournamentFollowPair-${pair.pairId}`}
          onPress={() => {
            state.follow({ label: pair.label, pairId: pair.pairId });
            setChoosing(false);
            setTyped('');
          }}
          accessibilityRole="button"
          style={[styles.pairChoice, { borderColor: palette.accent }]}
        >
          <Text style={[styles.pairChoiceText, { color: palette.ink }]}>{pair.label}</Text>
        </Pressable>
      )) : (
        <Button
          testID="tournamentFollowSave"
          label="Seguir"
          palette={palette}
          onPress={() => {
            if (!typed.trim()) return;
            state.follow({ label: typed.trim() });
            setChoosing(false);
            setTyped('');
          }}
        />
      )}
      <View style={styles.inline}>
        {state.followed ? (
          <Pressable onPress={() => { state.follow(null); setChoosing(false); }} accessibilityRole="button" style={styles.link}>
            <Text style={[styles.linkText, { color: palette.primary }]}>Dejar de seguir</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={() => setChoosing(false)} accessibilityRole="button" style={styles.link}>
          <Text style={[styles.linkText, { color: palette.muted }]}>Cancelar</Text>
        </Pressable>
      </View>
    </View>
  );
}

function AlertSwitch({ state, palette }: { state: EventTournamentState; palette: FiestaPalette }) {
  const [notice, setNotice] = useState<string | null>(null);
  const toggle = async (next: boolean) => {
    if (!next) {
      state.setAlertsEnabled(false);
      setNotice(null);
      return;
    }
    const permission = await alertPermission(true);
    if (permission === 'granted') {
      state.setAlertsEnabled(true);
      setNotice('Te avisaremos mientras tengas la app abierta: mesa, resultados, sorteo, final y campeones.');
    } else {
      setNotice(permission === 'denied'
        ? 'Activa las notificaciones de TDF Records en los ajustes del teléfono.'
        : 'Este dispositivo no admite avisos.');
    }
  };
  return (
    <View style={[styles.organizerRow, { backgroundColor: palette.paperRaised }]}>
      <Text style={styles.journeyIcon}>🔔</Text>
      <View style={{ flex: 1 }}>
        <Text style={[styles.body, { color: palette.ink, fontWeight: '800' }]}>Avisos del torneo</Text>
        {notice ? <Text style={[styles.small, { color: palette.muted }]}>{notice}</Text> : null}
      </View>
      <Switch testID="tournamentAlerts" value={state.alertsEnabled} onValueChange={(value) => void toggle(value)} accessibilityLabel="Avisos del torneo" />
    </View>
  );
}

function Podium({ podium, palette }: { podium: TournamentPodium; palette: FiestaPalette }) {
  const steps = [
    { place: '🥈', pair: podium.runnerUp, height: 70 },
    { place: '🥇', pair: podium.champion, height: 100 },
    { place: '🥉', pair: podium.third, height: 50 },
  ];
  return (
    <View testID="tournamentPodium" style={[styles.card, { backgroundColor: palette.paperRaised }]}>
      <Text accessibilityRole="header" style={[styles.cardTitle, { color: palette.ink, textAlign: 'center' }]}>🎉 Podio</Text>
      <View style={styles.podium}>
        {steps.map((step) => (
          <View key={step.place} style={styles.podiumColumn}>
            <Text style={styles.podiumMedal}>{step.place}</Text>
            <Text numberOfLines={3} style={[styles.podiumName, { color: palette.ink }]}>{step.pair?.label ?? '—'}</Text>
            <View style={[styles.podiumStep, { height: step.height, backgroundColor: step.place === '🥇' ? palette.gold : palette.accent }]} />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  extrasHeading: { fontWeight: '800', fontSize: 20 },
  extraButton: { minHeight: 48, borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wrapper: { gap: 14 },
  loading: { marginVertical: 32 },
  hero: { borderRadius: 24, padding: 18, gap: 12 },
  suits: { fontSize: 22, letterSpacing: 4, textAlign: 'center' },
  heroTitle: { fontSize: 28, fontWeight: '900', textAlign: 'center' },
  statRow: { flexDirection: 'row', justifyContent: 'space-around', flexWrap: 'wrap', rowGap: 8 },
  stat: { alignItems: 'center', minWidth: 70 },
  statValue: { fontSize: 28, fontWeight: '900' },
  statLabel: { fontSize: 13, fontWeight: '700', opacity: 0.9, textAlign: 'center' },
  progressTrack: { height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  progressFill: { height: 10, borderRadius: 5 },
  heroNote: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  updated: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
  card: { borderRadius: 20, padding: 16, gap: 10 },
  cardTitle: { fontSize: 20, fontWeight: '900' },
  kicker: { fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1 },
  body: { fontSize: 16, lineHeight: 22 },
  small: { fontSize: 14, lineHeight: 19 },
  code: { fontSize: 30, fontWeight: '900', letterSpacing: 2 },
  journey: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  journeyIcon: { fontSize: 36 },
  journeyTitle: { fontSize: 22, fontWeight: '900' },
  followStart: { minHeight: 60, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  followStartText: { fontSize: 19, fontWeight: '900' },
  input: { minHeight: 50, borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 12, fontSize: 17 },
  pairChoice: { minHeight: 50, borderRadius: 12, borderWidth: 2, justifyContent: 'center', paddingHorizontal: 14 },
  pairChoiceText: { fontSize: 17, fontWeight: '700' },
  inline: { flexDirection: 'row', gap: 16 },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 16, fontWeight: '800' },
  organizerRow: { borderRadius: 16, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  button: { minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 17, fontWeight: '800' },
  podium: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  podiumColumn: { flex: 1, alignItems: 'center', gap: 4 },
  podiumMedal: { fontSize: 34 },
  podiumName: { fontSize: 15, fontWeight: '800', textAlign: 'center' },
  podiumStep: { width: '100%', borderTopLeftRadius: 10, borderTopRightRadius: 10 },
});
