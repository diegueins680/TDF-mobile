import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';

import {
  EventTournamentAPI,
  type AdminTournament,
  type TournamentMatch,
  type TournamentMatchUpdate,
} from '../../api/eventTournament';
import type { FiestaPalette } from './eventProgram';
import { tournamentErrorMessage } from './tournamentCopy';

type Props = {
  eventId: number;
  match: TournamentMatch | null;
  chicasToWin: number;
  palette: FiestaPalette;
  onClose: () => void;
  onSaved: (admin: AdminTournament) => void;
};

/**
 * The organizer's result entry: tap the pair that won, adjust the loser's
 * chicas, set the table. The server checks the same rule (exactly one pair
 * reaches the chicas to win) and the permission.
 */
export function MatchResultSheet({ eventId, match, chicasToWin, palette, onClose, onSaved }: Props) {
  const [winner, setWinner] = useState<'A' | 'B' | null>(null);
  const [loserChicas, setLoserChicas] = useState(0);
  const [table, setTable] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!match) return;
    const played = typeof match.winnerPairId === 'number';
    const side = !played ? null : match.winnerPairId === match.pairA?.pairId ? 'A' : 'B';
    setWinner(side);
    setLoserChicas(side === 'A' ? match.chicasB ?? 0 : side === 'B' ? match.chicasA ?? 0 : 0);
    setTable(typeof match.tableNumber === 'number' ? match.tableNumber : null);
    setError(null);
  }, [match]);

  const save = useMutation({
    mutationFn: async (updates: TournamentMatchUpdate[]) => {
      let latest: AdminTournament | null = null;
      for (const update of updates) {
        latest = await EventTournamentAPI.updateMatch(eventId, (match as TournamentMatch).matchId, update);
      }
      return latest;
    },
    onSuccess: (admin) => {
      if (admin) onSaved(admin);
      onClose();
    },
    onError: (failure: Error) => setError(tournamentErrorMessage(failure.message)),
  });

  if (!match) return null;
  const tableChanged = table !== (typeof match.tableNumber === 'number' ? match.tableNumber : null);
  const updates: TournamentMatchUpdate[] = [];
  if (tableChanged) updates.push(table === null ? { action: 'table' } : { action: 'table', tableNumber: table });
  if (winner) {
    updates.push({
      action: 'result',
      chicasA: winner === 'A' ? chicasToWin : loserChicas,
      chicasB: winner === 'B' ? chicasToWin : loserChicas,
    });
  }
  const played = typeof match.winnerPairId === 'number';

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: palette.paper }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>¿Quién ganó?</Text>
          {(['A', 'B'] as const).map((side) => {
            const pair = side === 'A' ? match.pairA : match.pairB;
            const active = winner === side;
            return (
              <Pressable
                key={side}
                testID={`resultWinner-${side}`}
                onPress={() => setWinner(side)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={[
                  styles.winnerButton,
                  { borderColor: palette.win, backgroundColor: active ? palette.win : palette.paperRaised },
                ]}
              >
                <Text style={[styles.winnerText, { color: active ? '#FFFFFF' : palette.ink }]}>
                  {active ? '🏆 ' : ''}{pair?.label ?? 'Por definir'}
                </Text>
              </Pressable>
            );
          })}

          {winner ? (
            <Stepper
              label={`Chicas de la pareja que perdió (la ganadora tiene ${chicasToWin})`}
              value={loserChicas}
              min={0}
              max={chicasToWin - 1}
              onChange={setLoserChicas}
              palette={palette}
              testID="resultLoserChicas"
            />
          ) : null}

          <Stepper
            label="Mesa"
            value={table}
            min={1}
            max={999}
            onChange={setTable}
            palette={palette}
            testID="resultTable"
            allowEmpty
          />

          {error ? <Text style={[styles.error, { color: palette.primary }]} accessibilityLiveRegion="polite">{error}</Text> : null}

          <Pressable
            testID="resultSave"
            disabled={updates.length === 0 || save.isPending}
            onPress={() => save.mutate(updates)}
            accessibilityRole="button"
            style={[styles.primary, { backgroundColor: palette.primary, opacity: updates.length === 0 ? 0.5 : 1 }]}
          >
            {save.isPending
              ? <ActivityIndicator color={palette.primaryContrast} />
              : <Text style={[styles.primaryText, { color: palette.primaryContrast }]}>Guardar</Text>}
          </Pressable>
          {played ? (
            <Pressable
              testID="resultClear"
              disabled={save.isPending}
              onPress={() => save.mutate([{ action: 'clear_result' }])}
              accessibilityRole="button"
              style={[styles.secondary, { borderColor: palette.muted }]}
            >
              <Text style={[styles.secondaryText, { color: palette.ink }]}>Borrar resultado</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={onClose} accessibilityRole="button" style={styles.cancel}>
            <Text style={[styles.secondaryText, { color: palette.muted }]}>Cancelar</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

type StepperProps = {
  label: string;
  value: number | null;
  min: number;
  max: number;
  onChange: (value: number | null) => void;
  palette: FiestaPalette;
  testID: string;
  allowEmpty?: boolean;
};

function Stepper({ label, value, min, max, onChange, palette, testID, allowEmpty }: StepperProps) {
  const down = () => {
    if (value === null) return;
    if (value <= min) onChange(allowEmpty ? null : min);
    else onChange(value - 1);
  };
  const up = () => onChange(value === null ? min : Math.min(max, value + 1));
  return (
    <View style={styles.stepper}>
      <Text style={[styles.stepperLabel, { color: palette.ink }]}>{label}</Text>
      <View style={styles.stepperRow}>
        <Pressable testID={`${testID}-down`} onPress={down} accessibilityRole="button" accessibilityLabel={`Menos: ${label}`} style={[styles.stepButton, { backgroundColor: palette.accent }]}>
          <Text style={[styles.stepButtonText, { color: palette.accentContrast }]}>−</Text>
        </Pressable>
        <Text testID={`${testID}-value`} style={[styles.stepValue, { color: palette.ink }]}>{value ?? '—'}</Text>
        <Pressable testID={`${testID}-up`} onPress={up} accessibilityRole="button" accessibilityLabel={`Más: ${label}`} style={[styles.stepButton, { backgroundColor: palette.accent }]}>
          <Text style={[styles.stepButtonText, { color: palette.accentContrast }]}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12, paddingBottom: 36 },
  title: { fontSize: 24, fontWeight: '900' },
  winnerButton: { minHeight: 56, borderRadius: 16, borderWidth: 3, justifyContent: 'center', paddingHorizontal: 16 },
  winnerText: { fontSize: 18, fontWeight: '800' },
  stepper: { gap: 6 },
  stepperLabel: { fontSize: 15, fontWeight: '700' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  stepButton: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  stepButtonText: { fontSize: 30, fontWeight: '900', lineHeight: 34 },
  stepValue: { fontSize: 32, fontWeight: '900', minWidth: 56, textAlign: 'center' },
  error: { fontSize: 15, fontWeight: '700' },
  primary: { minHeight: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 18, fontWeight: '900' },
  secondary: { minHeight: 48, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontSize: 16, fontWeight: '700' },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
