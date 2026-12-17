// PROFILE-PHOTO-001: ask fans and customers without a profile photo to add
// one. The bar sits below each screen; the sheet lets them pick from the
// gallery or take a photo, crops it square with the system editor, shows it
// in a circle and uploads a 512 px JPEG. "Ahora no" waits seven days.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isAxiosError } from 'axios';

import { FanProfiles } from '../../api/fanProfile';
import { useSessionOwnership } from '../../hooks/useSessionOwnership';
import { t } from '../../i18n';
import { onboardingLanguage } from '../../localization/onboardingCopy';
import { useAuth } from '../../providers/AuthProvider';
import { useUserSettings } from '../../providers/UserSettingsProvider';
import { useAppTheme } from '../../theme/ThemeProvider';
import {
  type PickedPhoto,
  canSaveFanProfile,
  isProfilePhotoSnoozed,
  needsProfilePhoto,
  prepareProfilePhoto,
  snoozeProfilePhoto,
} from './profilePhoto';

// These outlive the tab layout, which remounts on navigation and sign-in.
let handledPartyId: string | null = null;
// Set when the server has no upload route yet: stop asking until restart.
let unavailable = false;

export function resetProfilePhotoPromptForTests() {
  handledPartyId = null;
  unavailable = false;
}

export type ProfilePhotoPromptState = {
  /** Account to ask, or null when there is nothing to ask. */
  partyId: string | null;
  initials: string;
  open: boolean;
  openSheet: () => void;
  /** "Ahora no": hide for seven days. */
  later: () => void;
  /** Close after a save or when the route is missing. */
  finish: () => void;
};

export function initialsOf(name: string | null | undefined): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1);
  return letters.map((word) => Array.from(word)[0]?.toLocaleUpperCase() ?? '').join('');
}

export function useProfilePhotoPrompt({ blocked = false }: { blocked?: boolean } = {}): ProfilePhotoPromptState {
  const { token, partyId, session } = useAuth();
  const [handled, setHandled] = useState(handledPartyId);
  const [askFor, setAskFor] = useState<string | null>(null);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const eligible = Boolean(token?.trim() && partyId)
    && !blocked
    && !unavailable
    && handled !== partyId
    && canSaveFanProfile(session?.roles);

  useEffect(() => {
    if (!eligible || !token || !partyId) return undefined;
    let cancelled = false;
    void (async () => {
      try {
        if (await isProfilePhotoSnoozed(partyId)) return;
        const profile = await FanProfiles.get(token);
        if (!cancelled && needsProfilePhoto(profile, partyId)) setAskFor(partyId);
      } catch {
        // No profile yet or no connection: ask another time.
      }
    })();
    return () => { cancelled = true; };
  }, [eligible, token, partyId]);

  const asks = eligible && askFor === partyId;
  const markHandled = () => {
    handledPartyId = partyId;
    setHandled(partyId);
    setOpenFor(null);
  };

  return {
    partyId: asks ? partyId : null,
    initials: initialsOf(session?.displayName),
    open: asks && openFor === partyId,
    openSheet: () => setOpenFor(partyId),
    later: () => {
      if (partyId) void snoozeProfilePhoto(partyId);
      markHandled();
    },
    finish: markHandled,
  };
}

function Placeholder({ initials, size, colors }: { initials: string; size: number; colors: Record<string, string> }) {
  return (
    <View
      style={[
        styles.placeholder,
        { width: size, height: size, borderRadius: size / 2, borderColor: colors.actionPrimary, backgroundColor: colors.surface },
      ]}
    >
      {initials
        ? <Text style={[styles.initials, { color: colors.actionPrimary, fontSize: size * 0.36 }]}>{initials}</Text>
        : <MaterialCommunityIcons name="account" size={size * 0.5} color={colors.actionPrimary} />}
      <View
        style={[
          styles.badge,
          { width: size * 0.36, height: size * 0.36, borderRadius: size * 0.18, backgroundColor: colors.actionPrimary, borderColor: colors.surfaceRaised },
        ]}
      >
        <MaterialCommunityIcons name="camera" size={size * 0.19} color={colors.actionPrimaryContrast} />
      </View>
    </View>
  );
}

export function ProfilePhotoBar({ prompt }: { prompt: ProfilePhotoPromptState }) {
  const { colors } = useAppTheme();
  const { locale } = useUserSettings();
  const language = onboardingLanguage(locale);
  if (!prompt.partyId) return null;
  const tr = (key: string) => t(`profilePhoto.${key}`, undefined, language);

  return (
    <View
      testID="profile-photo-bar"
      style={[styles.bar, { backgroundColor: colors.surfaceRaised, borderTopColor: colors.borderSubtle }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tr('open')}
        onPress={prompt.openSheet}
        hitSlop={4}
      >
        <Placeholder initials={prompt.initials} size={44} colors={colors} />
      </Pressable>
      <View style={styles.barText}>
        <Text maxFontSizeMultiplier={1.5} style={[styles.barTitle, { color: colors.textPrimary }]}>
          {tr('barTitle')}
        </Text>
        <View style={styles.barActions}>
          <Pressable accessibilityRole="button" onPress={prompt.openSheet} style={styles.textButton}>
            <Text maxFontSizeMultiplier={1.5} style={[styles.buttonText, { color: colors.actionPrimary }]}>
              {tr('open')}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={prompt.later} style={styles.textButton}>
            <Text maxFontSizeMultiplier={1.5} style={[styles.buttonText, { color: colors.textSecondary }]}>
              {tr('later')}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function ProfilePhotoSheet({ prompt }: { prompt: ProfilePhotoPromptState }) {
  if (!prompt.open) return null;
  // Keyed by account so a picked photo never carries over to another one.
  return <PhotoSheet key={prompt.partyId} prompt={prompt} />;
}

type Problem = 'camera_denied' | 'unreadable' | 'save' | 'too_large' | null;

function PhotoSheet({ prompt }: { prompt: ProfilePhotoPromptState }) {
  const { colors } = useAppTheme();
  const { locale } = useUserSettings();
  const { token, partyId } = useAuth();
  const captureSession = useSessionOwnership(partyId, token);
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const language = onboardingLanguage(locale);
  const tr = (key: string) => t(`profilePhoto.${key}`, undefined, language);

  const pick = async (source: 'library' | 'camera') => {
    if (busy) return;
    setProblem(null);
    try {
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setProblem('camera_denied');
          return;
        }
      }
      // The system editor crops to a square, as in other apps people use.
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 1,
      };
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync({ ...options, cameraType: ImagePicker.CameraType.front })
        : await ImagePicker.launchImageLibraryAsync(options);
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      setBusy(true);
      const prepared = await prepareProfilePhoto({ uri: asset.uri, width: asset.width, height: asset.height });
      setPhoto(prepared);
    } catch {
      setProblem('unreadable');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!photo || busy || !token) return;
    const stillOwnsSession = captureSession();
    setBusy(true);
    setProblem(null);
    try {
      await FanProfiles.uploadAvatar(token, photo.uri);
      if (!stillOwnsSession()) return;
      setSaved(true);
      setBusy(false);
      AccessibilityInfo.announceForAccessibility(tr('savedTitle'));
    } catch (error) {
      if (!stillOwnsSession()) return;
      const status = isAxiosError(error) ? error.response?.status : undefined;
      setBusy(false);
      if (status === 404 || status === 405) {
        // This server does not take photos yet; stop asking.
        unavailable = true;
        prompt.finish();
        return;
      }
      setProblem(status === 413 ? 'too_large' : 'save');
    }
  };

  const close = () => {
    if (busy) return;
    if (saved) prompt.finish();
    else prompt.later();
  };

  const primary = (label: string, onPress: () => void, icon?: keyof typeof MaterialCommunityIcons.glyphMap) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={[styles.primaryButton, { backgroundColor: colors.actionPrimary }, busy && styles.disabled]}
    >
      {busy
        ? <ActivityIndicator color={colors.actionPrimaryContrast} />
        : (
          <View style={styles.buttonRow}>
            {icon ? <MaterialCommunityIcons name={icon} size={20} color={colors.actionPrimaryContrast} /> : null}
            <Text style={[styles.buttonText, { color: colors.actionPrimaryContrast }]}>{label}</Text>
          </View>
        )}
    </Pressable>
  );

  const secondary = (label: string, onPress: () => void, icon?: keyof typeof MaterialCommunityIcons.glyphMap) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={[styles.secondaryButton, { borderColor: colors.borderSubtle }, busy && styles.disabled]}
    >
      <View style={styles.buttonRow}>
        {icon ? <MaterialCommunityIcons name={icon} size={20} color={colors.textPrimary} /> : null}
        <Text style={[styles.buttonText, { color: colors.textPrimary }]}>{label}</Text>
      </View>
    </Pressable>
  );

  const title = saved ? tr('savedTitle') : photo ? tr('confirmTitle') : tr('title');
  const body = saved ? tr('savedBody') : photo ? tr('confirmBody') : tr('body');

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.canvas }]}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr('close')}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={close}
            hitSlop={8}
            style={styles.closeButton}
          >
            <MaterialCommunityIcons name="close" size={24} color={colors.textSecondary} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.preview}>
            {photo
              ? (
                <View>
                  <Image
                    testID="profile-photo-preview"
                    accessibilityLabel={tr('previewLabel')}
                    source={{ uri: photo.uri }}
                    style={[styles.photo, { borderColor: colors.surfaceRaised }]}
                  />
                  {saved
                    ? (
                      <View style={[styles.savedBadge, { backgroundColor: colors.actionPrimary, borderColor: colors.canvas }]}>
                        <MaterialCommunityIcons name="check" size={26} color={colors.actionPrimaryContrast} />
                      </View>
                    )
                    : null}
                </View>
              )
              : <Placeholder initials={prompt.initials} size={160} colors={colors} />}
          </View>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>{body}</Text>
          {problem
            ? (
              <View
                accessibilityLiveRegion="polite"
                style={[styles.problem, { backgroundColor: colors.dangerSurface, borderColor: colors.dangerBorder }]}
              >
                <Text style={[styles.problemText, { color: colors.danger }]}>{tr(`problem.${problem}`)}</Text>
                {problem === 'camera_denied' && Platform.OS !== 'web'
                  ? (
                    <Pressable accessibilityRole="button" onPress={() => { void Linking.openSettings(); }} style={styles.textButton}>
                      <Text style={[styles.buttonText, { color: colors.actionPrimary }]}>{tr('openSettings')}</Text>
                    </Pressable>
                  )
                  : null}
              </View>
            )
            : null}
          <View style={styles.actions}>
            {saved
              ? primary(tr('done'), prompt.finish)
              : photo
                ? (
                  <>
                    {primary(tr('save'), () => { void save(); }, 'check')}
                    {secondary(tr('another'), () => { setPhoto(null); setProblem(null); })}
                  </>
                )
                : (
                  <>
                    {primary(tr('library'), () => { void pick('library'); }, 'image-multiple')}
                    {secondary(tr('camera'), () => { void pick('camera'); }, 'camera')}
                  </>
                )}
            {saved
              ? null
              : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy }}
                  disabled={busy}
                  onPress={close}
                  style={[styles.laterButton, busy && styles.disabled]}
                >
                  <Text style={[styles.buttonText, { color: colors.textSecondary }]}>{tr('later')}</Text>
                </Pressable>
              )}
          </View>
          {!saved ? <Text style={[styles.note, { color: colors.textSecondary }]}>{tr('note')}</Text> : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 2,
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 12,
  },
  barText: { flex: 1 },
  barTitle: { fontSize: 14, fontWeight: '700' },
  barActions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20 },
  textButton: { minHeight: 44, justifyContent: 'center' },
  buttonText: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  buttonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', columnGap: 8 },
  placeholder: { borderWidth: 2, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  initials: { fontWeight: '800' },
  badge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screen: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 12, paddingTop: 8 },
  closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 24, paddingBottom: 32, gap: 16, alignItems: 'stretch' },
  preview: { alignItems: 'center', paddingVertical: 8 },
  photo: { width: 160, height: 160, borderRadius: 80, borderWidth: 4 },
  savedBadge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 24, fontWeight: '800', textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  problem: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, gap: 2 },
  problemText: { fontSize: 14, lineHeight: 20 },
  actions: { gap: 12, marginTop: 4 },
  primaryButton: {
    minHeight: 50,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButton: {
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  laterButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  note: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
  disabled: { opacity: 0.5 },
});
