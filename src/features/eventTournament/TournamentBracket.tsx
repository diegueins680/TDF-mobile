import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { TournamentMatch, TournamentPairLabel } from '../../api/eventTournament';
import type { FiestaPalette } from './eventProgram';
import {
  bracketRounds,
  currentRoundKey,
  matchPhase,
  type BracketView,
} from './tournamentModel';

type Props = {
  view: BracketView;
  chicasToWin: number;
  palette: FiestaPalette;
  followedPairId: number | null;
  /** Present only for the organizer: opens the result sheet for a match. */
  onEditMatch?: (match: TournamentMatch) => void;
};

/** One round at a time, chosen with big buttons: no wide table and no zoom on a phone. */
export function TournamentBracket({ view, chicasToWin, palette, followedPairId, onEditMatch }: Props) {
  const rounds = useMemo(() => bracketRounds(view), [view]);
  const current = useMemo(() => currentRoundKey(view), [view]);
  const [selected, setSelected] = useState<string | null>(current);

  // Follow the play: move on when the round being watched is finished.
  useEffect(() => {
    setSelected(current);
  }, [current]);

  const round = rounds.find((entry) => entry.key === selected) ?? rounds[0];
  if (!round) return null;

  return (
    <View style={styles.wrapper}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.roundRow}>
        {rounds.map((entry) => {
          const active = entry.key === round.key;
          const done = entry.matches.every((match) => {
            const phase = matchPhase(match);
            return phase === 'played' || phase === 'bye';
          });
          return (
            <Pressable
              key={entry.key}
              testID={`tournamentRound-${entry.key}`}
              onPress={() => setSelected(entry.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${entry.title}${done ? ', terminada' : ''}`}
              style={[
                styles.roundPill,
                { borderColor: palette.accent, backgroundColor: active ? palette.accent : palette.paperRaised },
              ]}
            >
              <Text style={[styles.roundPillText, { color: active ? palette.accentContrast : palette.accent }]}>
                {done ? '✓ ' : ''}{entry.shortTitle}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <Text accessibilityRole="header" style={[styles.roundTitle, { color: palette.ink }]}>{round.title}</Text>
      {round.matches.map((match) => (
        <MatchCard
          key={match.matchId}
          match={match}
          chicasToWin={chicasToWin}
          palette={palette}
          followedPairId={followedPairId}
          onEdit={onEditMatch && !match.bye && match.pairA && match.pairB ? () => onEditMatch(match) : undefined}
        />
      ))}
    </View>
  );
}

type MatchCardProps = {
  match: TournamentMatch;
  chicasToWin: number;
  palette: FiestaPalette;
  followedPairId: number | null;
  onEdit?: () => void;
};

function MatchCard({ match, chicasToWin, palette, followedPairId, onEdit }: MatchCardProps) {
  const phase = matchPhase(match);
  const mine = followedPairId !== null
    && (match.pairA?.pairId === followedPairId || match.pairB?.pairId === followedPairId);
  const status = phase === 'played' ? 'Terminada'
    : phase === 'bye' ? 'Pasa directo'
    : phase === 'ready' ? 'Por jugar'
    : 'Esperando rival';
  const table = typeof match.tableNumber === 'number' ? `Mesa ${match.tableNumber}` : null;

  return (
    <View
      testID={`tournamentMatch-${match.matchId}`}
      style={[
        styles.matchCard,
        { backgroundColor: palette.paperRaised, borderColor: mine ? palette.gold : 'transparent' },
        mine && styles.matchCardMine,
      ]}
    >
      <View style={styles.matchHeader}>
        {table ? (
          <View style={[styles.tableBadge, { backgroundColor: palette.primary }]}>
            <Text style={[styles.tableBadgeText, { color: palette.primaryContrast }]}>{table}</Text>
          </View>
        ) : null}
        <Text style={[styles.matchStatus, { color: phase === 'ready' ? palette.primary : palette.muted }]}>
          {phase === 'ready' ? '● ' : ''}{status}
        </Text>
        {mine ? <Text style={[styles.mineTag, { color: palette.ink, backgroundColor: palette.gold }]}>Tu pareja</Text> : null}
      </View>
      <PairRow
        pair={match.pairA}
        chicas={match.chicasA}
        chicasToWin={chicasToWin}
        winner={phase === 'played' ? match.winnerPairId === match.pairA?.pairId : null}
        followed={match.pairA?.pairId === followedPairId}
        palette={palette}
      />
      {match.bye ? null : (
        <PairRow
          pair={match.pairB}
          chicas={match.chicasB}
          chicasToWin={chicasToWin}
          winner={phase === 'played' ? match.winnerPairId === match.pairB?.pairId : null}
          followed={match.pairB?.pairId === followedPairId}
          palette={palette}
        />
      )}
      {onEdit ? (
        <Pressable
          testID={`tournamentEditMatch-${match.matchId}`}
          onPress={onEdit}
          accessibilityRole="button"
          accessibilityLabel={phase === 'played' ? 'Corregir resultado o mesa' : 'Anotar resultado o mesa'}
          style={[styles.editButton, { borderColor: palette.accent }]}
        >
          <Text style={[styles.editButtonText, { color: palette.accent }]}>
            {phase === 'played' ? '✎ Corregir' : '✎ Anotar resultado'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type PairRowProps = {
  pair?: TournamentPairLabel | null;
  chicas?: number | null;
  chicasToWin: number;
  winner: boolean | null;
  followed: boolean;
  palette: FiestaPalette;
};

function PairRow({ pair, chicas, chicasToWin, winner, followed, palette }: PairRowProps) {
  const won = typeof chicas === 'number' ? chicas : 0;
  const color = winner === false ? palette.lose : palette.ink;
  const total = Math.max(chicasToWin, won);
  return (
    <View
      style={styles.pairRow}
      accessible
      accessibilityLabel={`${pair?.label ?? 'Por definir'}${typeof chicas === 'number' ? `, ${chicas} chicas` : ''}${winner ? ', ganadora' : ''}`}
    >
      <Text style={[styles.pairIcon, { color: winner ? palette.win : palette.muted }]}>{winner ? '🏆' : '♠'}</Text>
      <Text
        numberOfLines={2}
        style={[
          styles.pairName,
          { color, fontWeight: winner || followed ? '800' : '600' },
          winner === false && styles.pairLost,
        ]}
      >
        {pair?.label ?? 'Por definir'}
      </Text>
      <View style={styles.chicas}>
        {Array.from({ length: total }, (_, index) => (
          <View
            key={index}
            style={[
              styles.chica,
              { borderColor: winner === false ? palette.lose : palette.primary },
              index < won && { backgroundColor: winner === false ? palette.lose : palette.primary },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 12 },
  roundRow: { gap: 8, paddingVertical: 2 },
  roundPill: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 2, justifyContent: 'center' },
  roundPillText: { fontSize: 16, fontWeight: '800' },
  roundTitle: { fontSize: 22, fontWeight: '900', marginTop: 4 },
  matchCard: {
    borderRadius: 18,
    padding: 14,
    gap: 10,
    borderWidth: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  matchCardMine: { shadowOpacity: 0.2 },
  matchHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  tableBadge: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  tableBadgeText: { fontSize: 16, fontWeight: '900' },
  matchStatus: { fontSize: 15, fontWeight: '700' },
  mineTag: { marginLeft: 'auto', fontSize: 13, fontWeight: '900', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  pairRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  pairIcon: { fontSize: 20, width: 26, textAlign: 'center' },
  pairName: { flex: 1, fontSize: 18 },
  pairLost: { textDecorationLine: 'line-through' },
  chicas: { flexDirection: 'row', gap: 6 },
  chica: { width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  editButton: { minHeight: 44, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  editButtonText: { fontSize: 16, fontWeight: '800' },
});
