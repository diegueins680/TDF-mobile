import { useState, type ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import {
  EventTournamentAPI,
  tournamentPublicQueryKey,
  type PublicTournament,
  type TournamentSignupResponse,
} from '../../api/eventTournament';
import type { FiestaPalette } from './eventProgram';
import { tournamentErrorMessage } from './tournamentCopy';
import { formatTournamentFee } from './tournamentModel';

type Props = {
  tournament: PublicTournament;
  palette: FiestaPalette;
  onRegistered: (result: TournamentSignupResponse) => void;
};

const PHONE = /^[+\d][\d\s-]{6,19}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** No account needed, as on the web: the fee is paid to the organizer. */
export function TournamentSignup({ tournament, palette, onRegistered }: Props) {
  const qc = useQueryClient();
  const [player1, setPlayer1] = useState('');
  const [player2, setPlayer2] = useState('');
  const [pairName, setPairName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signUp = useMutation({
    mutationFn: () => EventTournamentAPI.signUp(tournament.eventId, {
      player1Name: player1.trim(),
      player2Name: player2.trim(),
      pairName: pairName.trim() || undefined,
      contactPhone: phone.trim(),
      contactEmail: email.trim() || undefined,
      termsAccepted: terms,
    }),
    onSuccess: (result) => {
      void qc.invalidateQueries({ queryKey: tournamentPublicQueryKey(tournament.eventId) });
      onRegistered(result);
    },
    onError: (failure: Error) => setError(tournamentErrorMessage(failure.message)),
  });

  const submit = () => {
    if (player1.trim().length < 2 || player2.trim().length < 2) {
      setError('Escribe el nombre completo de las dos personas.');
      return;
    }
    if (!PHONE.test(phone.trim())) {
      setError('Escribe un teléfono de contacto válido.');
      return;
    }
    if (email.trim() && !EMAIL.test(email.trim())) {
      setError('El correo no parece válido.');
      return;
    }
    if (!terms) {
      setError('Acepta las condiciones del torneo para inscribirte.');
      return;
    }
    setError(null);
    signUp.mutate();
  };

  const field = (
    label: string,
    value: string,
    onChange: (text: string) => void,
    testID: string,
    extra: Partial<ComponentProps<typeof TextInput>> = {},
  ) => (
    <View style={styles.field}>
      <Text style={[styles.label, { color: palette.ink }]}>{label}</Text>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        accessibilityLabel={label}
        placeholderTextColor={palette.muted}
        style={[styles.input, { borderColor: palette.muted, color: palette.ink, backgroundColor: palette.paperRaised }]}
        {...extra}
      />
    </View>
  );

  return (
    <View style={[styles.card, { backgroundColor: palette.paperRaised }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>Inscribe a tu pareja</Text>
      <Text style={[styles.note, { color: palette.muted }]}>
        {formatTournamentFee(tournament.feeMinor, tournament.currency)} por pareja. Se paga al organizador, por transferencia o en la puerta.
      </Text>
      {field('Jugador o jugadora 1', player1, setPlayer1, 'signupPlayer1', { autoCapitalize: 'words', autoComplete: 'name' })}
      {field('Jugador o jugadora 2', player2, setPlayer2, 'signupPlayer2', { autoCapitalize: 'words' })}
      {field('Nombre de la pareja (opcional)', pairName, setPairName, 'signupPairName', { autoCapitalize: 'words', placeholder: 'Los Chullas' })}
      {field('Teléfono de contacto', phone, setPhone, 'signupPhone', { keyboardType: 'phone-pad', autoComplete: 'tel', placeholder: '09…' })}
      {field('Correo (opcional)', email, setEmail, 'signupEmail', { keyboardType: 'email-address', autoCapitalize: 'none', autoComplete: 'email' })}
      <View style={styles.termsRow}>
        <Switch testID="signupTerms" value={terms} onValueChange={setTerms} accessibilityLabel="Acepto las condiciones del torneo" />
        <Text style={[styles.terms, { color: palette.ink }]}>
          Acepto las condiciones del torneo. Los nombres aparecerán en la llave pública; el teléfono y el correo solo los ve el organizador.
        </Text>
      </View>
      {error ? <Text style={[styles.error, { color: palette.primary }]} accessibilityLiveRegion="polite">{error}</Text> : null}
      <Pressable
        testID="signupSubmit"
        onPress={submit}
        disabled={signUp.isPending}
        accessibilityRole="button"
        style={[styles.submit, { backgroundColor: palette.primary }]}
      >
        {signUp.isPending
          ? <ActivityIndicator color={palette.primaryContrast} />
          : <Text style={[styles.submitText, { color: palette.primaryContrast }]}>Inscribirnos</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: '900' },
  note: { fontSize: 15, lineHeight: 21 },
  field: { gap: 4 },
  label: { fontSize: 15, fontWeight: '700' },
  input: { minHeight: 50, borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 12, fontSize: 17 },
  termsRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  terms: { flex: 1, fontSize: 14, lineHeight: 20 },
  error: { fontSize: 15, fontWeight: '700' },
  submit: { minHeight: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  submitText: { fontSize: 18, fontWeight: '900' },
});
