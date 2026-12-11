import { useRef, useState } from 'react';
import { Button, Switch, Text, TextInput, View } from 'react-native';
import { isAxiosError } from 'axios';

import { claimCommunityReferral, issueCommunityReferral } from '../api/communityReferrals';
import { usePartyOwnership } from '../hooks/usePartyOwnership';
import { useAppTheme } from '../theme/ThemeProvider';

export function CommunityReferralPanel({ token, partyId }: { token: string; partyId: string }) {
  const { colors } = useAppTheme();
  const ownsParty = usePartyOwnership(partyId);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState(false);
  const [issued, setIssued] = useState('');
  const [entered, setEntered] = useState('');
  const [consent, setConsent] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState('');
  const consentLabel = 'Acepto vincular mi cuenta con quien me invitó y que TDF mida mi primera acción.';

  async function submit(action: 'issue' | 'claim') {
    if (busy.current || !ownsParty(partyId)) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      if (action === 'issue') {
        const code = await issueCommunityReferral(token);
        if (ownsParty(partyId)) setIssued(code);
      } else {
        await claimCommunityReferral(token, { referralToken: entered.trim(), consentToAttribution: consent });
        if (ownsParty(partyId)) {
          setAccepted(true);
          setEntered('');
        }
      }
    } catch (err) {
      if (ownsParty(partyId)) {
        const status = isAxiosError(err) ? err.response?.status : undefined;
        if (status === 404 || status === 503) setError('Los referidos todavía no están disponibles. Inténtalo más tarde.');
        else if (status === 409) setError('Este código no se puede atribuir a tu cuenta.');
        else if (action === 'claim') setError('No se confirmó el referido. Revisa el código y vuelve a intentarlo.');
        else setError('No pudimos obtener tu código. Vuelve a intentarlo.');
      }
    } finally {
      busy.current = false;
      if (ownsParty(partyId)) setPending(false);
    }
  }

  return <View style={{ gap: 12 }}>
    <Button title={open ? 'Cerrar invitaciones' : 'Invitaciones de la comunidad'} onPress={() => setOpen(!open)} />
    {open && <>
      {issued ? <View>
        <Text style={{ color: colors.textPrimary }}>Tu código para compartir</Text>
        <Text selectable style={{ color: colors.textPrimary }}>{issued}</Text>
      </View> : <Button title="Obtener mi código para invitar" disabled={pending} onPress={() => void submit('issue')} />}
      {accepted ? <Text accessibilityLiveRegion="polite" style={{ color: colors.success }}>Registramos tu referido.</Text> : <>
        <Text style={{ color: colors.textPrimary }}>Si alguien te invitó, puedes registrar su código durante tus primeras 24 horas, antes de completar la bienvenida.</Text>
        <TextInput accessibilityLabel="Código de quien te invitó" placeholder="Código de quien te invitó"
          placeholderTextColor={colors.textSecondary} autoCapitalize="none" autoCorrect={false}
          editable={!pending} value={entered} onChangeText={value => { setEntered(value); setConsent(false); }}
          style={{ minHeight: 48, paddingHorizontal: 10, color: colors.textPrimary, borderColor: colors.border, borderWidth: 1 }} />
        <Text style={{ color: colors.textPrimary }}>{consentLabel}</Text>
        <Switch accessibilityLabel={consentLabel} value={consent} onValueChange={setConsent} disabled={pending} />
        <Button title="Registrar referido" disabled={pending || !consent || !entered.trim()} onPress={() => void submit('claim')} />
      </>}
      {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
    </>}
  </View>;
}
