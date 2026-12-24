import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Events } from '../../api/events';
import type { ID } from '../../types';
import {
  acceptedOutcome,
  createRecentCodeGate,
  extractTicketCode,
  isConnectionFailure,
  notATicketOutcome,
  pendingOutcome,
  rejectedOutcome,
  type ScanOutcome,
} from '../../lib/ticketCheckInScan';
import type { ScanProgram, ScanResult } from '../../lib/qrScanProgram';
import { notificationError, notificationSuccess } from '../../utils/haptics';

type Props = {
  eventId: ID;
  eventTitle?: string | null;
  onClose: () => void;
  /** What the scanner reads. Defaults to the door check-in of this event's tickets. */
  program?: ScanProgram;
};

/** Door check-in of one event's tickets. */
export const ticketScanProgram = (eventId: ID): ScanProgram => ({
  title: 'Control de entradas',
  hint: 'Apunta la cámara al QR de la entrada. Se registra solo y puedes seguir con la siguiente. Necesitas conexión a internet.',
  counter: 'Ingresos registrados en esta sesión',
  closeLabel: 'Cerrar el control de entradas',
  manualLabel: 'Código de la entrada',
  manualPlaceholder: 'TDF-…',
  manualInvalid: 'Escribe el código tal como aparece en la entrada, sin espacios.',
  manualSubmit: 'Registrar ingreso',
  noPermission: 'No tenemos permiso para usar la cámara. Actívalo para escanear, o escribe el código de la entrada abajo.',
  read: extractTicketCode,
  pending: pendingOutcome,
  run: async (code) => {
    const ticket = await Events.checkInTicket(eventId, code);
    return { outcome: acceptedOutcome(code, ticket.holderName), counted: true };
  },
  rejected: rejectedOutcome,
  unreadable: notATicketOutcome,
});

const OUTCOME_COLORS: Record<ScanOutcome['severity'], { background: string; border: string; text: string }> = {
  info: { background: '#eff6ff', border: '#93c5fd', text: '#1e3a8a' },
  success: { background: '#ecfdf5', border: '#34d399', text: '#065f46' },
  warning: { background: '#fffbeb', border: '#f59e0b', text: '#78350f' },
  error: { background: '#fef2f2', border: '#f87171', text: '#7f1d1d' },
};

/**
 * QR scanner for one event. Mount it only while it is open: unmounting it
 * releases the camera. Every scan or typed code goes to the server; nothing is
 * queued, so without a connection nobody is admitted.
 */
export function TicketCheckInScanner({ eventId, eventTitle, onClose, program }: Props) {
  const ticketProgram = useMemo(() => ticketScanProgram(eventId), [eventId]);
  const active = program ?? ticketProgram;
  const programRef = useRef(active);
  programRef.current = active;
  const [permission, requestPermission] = useCameraPermissions();
  const [appActive, setAppActive] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
  const [outcome, setOutcome] = useState<ScanResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [admitted, setAdmitted] = useState(0);
  const [manualCode, setManualCode] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const gateRef = useRef(createRecentCodeGate());
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const askedRef = useRef(false);
  // Codes whose last attempt got no server answer: the admission may have been recorded.
  const unconfirmedRef = useRef(new Set<string>());
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Leaving the screen closes the scanner, which unmounts the camera.
  useFocusEffect(
    useCallback(() => () => onCloseRef.current(), []),
  );

  // The camera is released while the app is in the background.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active');
    });
    return () => subscription.remove();
  }, []);

  // Ask once, as soon as the scanner opens, when the system has not asked yet.
  useEffect(() => {
    if (askedRef.current || !permission || permission.granted || !permission.canAskAgain) return;
    if (permission.status !== 'undetermined') return;
    askedRef.current = true;
    void requestPermission().catch(() => undefined);
  }, [permission, requestPermission]);

  const submit = useCallback(async (code: string): Promise<boolean> => {
    busyRef.current = true;
    setChecking(true);
    setOutcome(programRef.current.pending(code));
    let accepted = false;
    try {
      const result = await programRef.current.run(code);
      accepted = true;
      unconfirmedRef.current.delete(code);
      if (!mountedRef.current) return accepted;
      setOutcome(result.outcome);
      if (result.counted) {
        setAdmitted((count) => count + 1);
        void notificationSuccess().catch(() => undefined);
      }
    } catch (err) {
      const afterUnconfirmed = unconfirmedRef.current.has(code);
      if (isConnectionFailure(err)) unconfirmedRef.current.add(code);
      else unconfirmedRef.current.delete(code);
      if (!mountedRef.current) return accepted;
      setOutcome(programRef.current.rejected(code, err, afterUnconfirmed));
      void notificationError().catch(() => undefined);
    } finally {
      // Sightings were not sent while busy, so restart the code's window now:
      // a slow check-in must not let the same QR straight back in.
      gateRef.current.touch(code, Date.now());
      busyRef.current = false;
      if (mountedRef.current) setChecking(false);
    }
    return accepted;
  }, []);

  const handleBarcode = useCallback((result: Pick<BarcodeScanningResult, 'data'>) => {
    const raw = typeof result?.data === 'string' ? result.data : '';
    const code = programRef.current.read(raw);
    const key = code ?? raw.trim();
    if (!key) return;
    const now = Date.now();
    if (busyRef.current) {
      gateRef.current.refresh(key, now);
      return;
    }
    if (!gateRef.current.admit(key, now)) return;
    if (!code) {
      setOutcome(programRef.current.unreadable());
      return;
    }
    void submit(code);
  }, [submit]);

  const handleManualSubmit = useCallback(() => {
    if (busyRef.current) return;
    const code = programRef.current.read(manualCode);
    if (!code) {
      setManualError(programRef.current.manualInvalid);
      return;
    }
    setManualError(null);
    void submit(code).then((accepted) => {
      if (accepted && mountedRef.current) setManualCode('');
    });
  }, [manualCode, submit]);

  const granted = permission?.granted === true;
  const cameraOn = granted && appActive;
  const colors = outcome ? OUTCOME_COLORS[outcome.severity] : null;

  const renderCamera = () => {
    if (!permission) {
      return <Text style={styles.cameraMessage}>Comprobando el permiso de la cámara…</Text>;
    }
    if (!granted) {
      return (
        <View style={styles.permissionBox}>
          <Text style={styles.cameraMessage} accessibilityRole="alert">
            {active.noPermission}
          </Text>
          <TouchableOpacity
            style={styles.permissionButton}
            accessibilityRole="button"
            onPress={() => {
              if (permission.canAskAgain) {
                void requestPermission().catch(() => undefined);
              } else {
                void Linking.openSettings().catch(() => undefined);
              }
            }}
          >
            <Text style={styles.permissionButtonText}>{permission.canAskAgain ? 'Permitir cámara' : 'Abrir ajustes'}</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (!cameraOn) {
      return <Text style={styles.cameraMessage}>Cámara en pausa.</Text>;
    }
    return (
      <>
        <CameraView
          testID="ticketCheckInCamera"
          style={StyleSheet.absoluteFillObject}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={handleBarcode}
        />
        <View pointerEvents="none" style={styles.reticle} />
      </>
    );
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title} accessibilityRole="header">{active.title}</Text>
            {eventTitle ? <Text style={styles.subtitle} numberOfLines={1}>{eventTitle}</Text> : null}
          </View>
          <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel={active.closeLabel} style={styles.closeButton}>
            <Text style={styles.closeButtonText}>Cerrar</Text>
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.hint}>{active.hint}</Text>
          <View style={styles.cameraBox}>{renderCamera()}</View>

          {outcome && colors ? (
            <View
              testID="ticketCheckInOutcome"
              style={[styles.outcome, { backgroundColor: colors.background, borderColor: colors.border }]}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
            >
              <View style={styles.outcomeTitleRow}>
                {checking && outcome.severity === 'info' ? <ActivityIndicator size="small" color={colors.text} /> : null}
                <Text style={[styles.outcomeTitle, { color: colors.text }]}>{outcome.title}</Text>
              </View>
              {outcome.detail ? <Text style={[styles.outcomeDetail, { color: colors.text }]}>{outcome.detail}</Text> : null}
              {outcome.action ? (
                <TouchableOpacity
                  onPress={outcome.action.onPress}
                  accessibilityRole="button"
                  style={[styles.outcomeAction, { borderColor: colors.text }]}
                >
                  <Text style={[styles.outcomeActionText, { color: colors.text }]}>{outcome.action.label}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
          {admitted > 0 ? (
            <Text style={styles.counter}>{active.counter}: {admitted}</Text>
          ) : null}

          <View style={styles.manualCard}>
            <Text style={styles.manualLabel} nativeID="ticketCheckInManualLabel">{active.manualLabel}</Text>
            <TextInput
              value={manualCode}
              onChangeText={(value) => {
                setManualCode(value);
                if (manualError) setManualError(null);
              }}
              placeholder={active.manualPlaceholder}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              returnKeyType="send"
              onSubmitEditing={handleManualSubmit}
              accessibilityLabel={active.manualLabel}
              accessibilityLabelledBy="ticketCheckInManualLabel"
              style={styles.input}
            />
            {manualError ? <Text style={styles.manualError}>{manualError}</Text> : null}
            <TouchableOpacity
              onPress={handleManualSubmit}
              disabled={checking || !manualCode.trim()}
              accessibilityRole="button"
              accessibilityState={{ disabled: checking || !manualCode.trim() }}
              style={[styles.submitButton, (checking || !manualCode.trim()) && styles.submitButtonDisabled]}
            >
              <Text style={styles.submitButtonText}>{checking ? 'Verificando…' : active.manualSubmit}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0b10' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  headerText: { flex: 1 },
  title: { color: '#ffffff', fontSize: 20, fontWeight: '700' },
  subtitle: { color: '#c4c4cc', fontSize: 14, marginTop: 2 },
  closeButton: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: '#27272f', minHeight: 44, justifyContent: 'center' },
  closeButtonText: { color: '#ffffff', fontWeight: '600', fontSize: 15 },
  content: { paddingHorizontal: 16, paddingBottom: 32, gap: 14 },
  hint: { color: '#d4d4d8', fontSize: 14 },
  cameraBox: { height: 320, borderRadius: 16, overflow: 'hidden', backgroundColor: '#18181f', justifyContent: 'center', alignItems: 'center' },
  reticle: { width: 200, height: 200, borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)', borderRadius: 18 },
  cameraMessage: { color: '#f4f4f5', textAlign: 'center', padding: 16, fontSize: 15 },
  permissionBox: { alignItems: 'center', gap: 8, padding: 8 },
  permissionButton: { backgroundColor: '#8b5cf6', borderRadius: 10, paddingHorizontal: 18, paddingVertical: 12, minHeight: 44 },
  permissionButtonText: { color: '#ffffff', fontWeight: '700' },
  outcome: { borderWidth: 2, borderRadius: 14, padding: 14, gap: 4 },
  outcomeTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  outcomeTitle: { fontSize: 19, fontWeight: '800', flexShrink: 1 },
  outcomeDetail: { fontSize: 15 },
  outcomeAction: { alignSelf: 'flex-start', borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, minHeight: 44, justifyContent: 'center', marginTop: 6 },
  outcomeActionText: { fontWeight: '700', fontSize: 15 },
  counter: { color: '#d4d4d8', fontSize: 14 },
  manualCard: { backgroundColor: '#18181f', borderRadius: 14, padding: 14, gap: 10 },
  manualLabel: { color: '#f4f4f5', fontWeight: '600', fontSize: 15 },
  input: { backgroundColor: '#ffffff', color: '#111113', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  manualError: { color: '#fca5a5', fontSize: 14 },
  submitButton: { backgroundColor: '#8b5cf6', borderRadius: 10, paddingVertical: 12, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  submitButtonDisabled: { opacity: 0.5 },
  submitButtonText: { color: '#ffffff', fontWeight: '700', fontSize: 16 },
});
