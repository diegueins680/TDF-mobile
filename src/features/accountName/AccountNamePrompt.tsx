// AUTH-ENTRY-003: accounts created without a name are called "Cuenta TDF".
// Ask their owner for a real one; "Ahora no" hides the prompt until the app
// starts again.
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FanProfiles } from '../../api/fanProfile';
import FormField from '../../components/FormField';
import { useSessionOwnership } from '../../hooks/useSessionOwnership';
import { t } from '../../i18n';
import { onboardingLanguage } from '../../localization/onboardingCopy';
import { useAuth } from '../../providers/AuthProvider';
import { useUserSettings } from '../../providers/UserSettingsProvider';
import { useAppTheme } from '../../theme/ThemeProvider';
import { MAX_ACCOUNT_NAME_CHARS, isValidAccountName, needsAccountName } from './accountName';

// Outlives the tab layout, which remounts on navigation and sign-in.
let handledPartyId: string | null = null;

export function resetAccountNamePromptForTests() {
  handledPartyId = null;
}

export type AccountNamePromptState = {
  /** Account to ask, or null when there is nothing to ask. */
  partyId: string | null;
  open: boolean;
  openDialog: () => void;
  finish: () => void;
};

export function useAccountNamePrompt(): AccountNamePromptState {
  const { token, partyId, session } = useAuth();
  const [handled, setHandled] = useState(handledPartyId);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const asks = Boolean(token?.trim() && partyId)
    && handled !== partyId
    && needsAccountName(session?.displayName, session?.roles);

  return {
    partyId: asks ? partyId : null,
    open: asks && openFor === partyId,
    openDialog: () => setOpenFor(partyId),
    finish: () => {
      handledPartyId = partyId;
      setHandled(partyId);
      setOpenFor(null);
    },
  };
}

export function AccountNameBar({ prompt }: { prompt: AccountNamePromptState }) {
  const { colors } = useAppTheme();
  const { locale } = useUserSettings();
  const language = onboardingLanguage(locale);
  if (!prompt.partyId) return null;

  return (
    <View
      testID="account-name-bar"
      style={[styles.bar, { backgroundColor: colors.surfaceRaised, borderTopColor: colors.borderSubtle }]}
    >
      <Text maxFontSizeMultiplier={1.5} style={[styles.barTitle, { color: colors.textPrimary }]}>
        {t('accountName.title', undefined, language)}
      </Text>
      <View style={styles.barActions}>
        <Pressable accessibilityRole="button" onPress={prompt.openDialog} style={styles.textButton}>
          <Text maxFontSizeMultiplier={1.5} style={[styles.buttonText, { color: colors.actionPrimary }]}>
            {t('accountName.open', undefined, language)}
          </Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={prompt.finish} style={styles.textButton}>
          <Text maxFontSizeMultiplier={1.5} style={[styles.buttonText, { color: colors.textSecondary }]}>
            {t('accountName.later', undefined, language)}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export function AccountNameDialog({ prompt }: { prompt: AccountNamePromptState }) {
  if (!prompt.open) return null;
  // Keyed by account so a typed name never carries over to another one.
  return <NameForm key={prompt.partyId} prompt={prompt} />;
}

function NameForm({ prompt }: { prompt: AccountNamePromptState }) {
  const { colors } = useAppTheme();
  const { locale } = useUserSettings();
  const { token, partyId, refreshSession } = useAuth();
  const captureSession = useSessionOwnership(partyId, token);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const language = onboardingLanguage(locale);
  const tr = (key: string) => t(`accountName.${key}`, undefined, language);
  const disabled = saving || !isValidAccountName(name);

  const save = async () => {
    if (disabled || !token) return;
    const stillOwnsSession = captureSession();
    setSaving(true);
    setFailed(false);
    try {
      await FanProfiles.saveDisplayName(token, name.trim());
      if (!stillOwnsSession()) return;
      prompt.finish();
      // The server renamed the account; show the new name everywhere.
      void refreshSession();
    } catch {
      if (!stillOwnsSession()) return;
      setFailed(true);
      setSaving(false);
    }
  };

  const close = () => { if (!saving) prompt.finish(); };

  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.canvas }]}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.screen}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{tr('title')}</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>{tr('body')}</Text>
            <FormField
              label={tr('label')}
              value={name}
              onChangeText={setName}
              error={failed ? tr('error') : null}
              editable={!saving}
              autoFocus
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              maxLength={MAX_ACCOUNT_NAME_CHARS}
              returnKeyType="done"
              onSubmitEditing={() => { void save(); }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr('save')}
              accessibilityState={{ disabled, busy: saving }}
              disabled={disabled}
              onPress={() => { void save(); }}
              style={[styles.primaryButton, { backgroundColor: colors.actionPrimary }, disabled && styles.disabled]}
            >
              {saving
                ? <ActivityIndicator color={colors.actionPrimaryContrast} />
                : <Text style={[styles.buttonText, { color: colors.actionPrimaryContrast }]}>{tr('save')}</Text>}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: saving }}
              disabled={saving}
              onPress={close}
              style={[styles.laterButton, saving && styles.disabled]}
            >
              <Text style={[styles.buttonText, { color: colors.textSecondary }]}>{tr('later')}</Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bar: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 2 },
  barTitle: { fontSize: 14, fontWeight: '700' },
  barActions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20 },
  textButton: { minHeight: 44, justifyContent: 'center' },
  buttonText: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  screen: { flex: 1 },
  content: { padding: 20, gap: 16 },
  title: { fontSize: 22, fontWeight: '800' },
  body: { fontSize: 15, lineHeight: 22 },
  primaryButton: { minHeight: 48, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  laterButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.5 },
});
