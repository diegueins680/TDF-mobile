import React, { useCallback, useMemo, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { EventIncentive } from '../../api/eventIncentive';
import { Events } from '../../api/events';
import {
  incentiveActionLabel,
  voucherAcceptedOutcome,
  voucherPendingOutcome,
  voucherRejectedOutcome,
} from '../../lib/eventIncentiveScan';
import { classifyPlatformQr, eventDetailRoute, readPlatformQr } from '../../lib/platformQrScan';
import type { ScanProgram } from '../../lib/qrScanProgram';
import { acceptedOutcome, pendingOutcome, rejectedOutcome } from '../../lib/ticketCheckInScan';
import { useAuth } from '../../providers/AuthProvider';
import type { ID } from '../../types';
import { TicketCheckInScanner } from '../tickets/TicketCheckInScanner';

type Props = {
  eventId: ID;
  eventTitle?: string | null;
};

export const eventAdminAccessQueryKey = (eventId: ID, partyId: string | null | undefined) =>
  ['event-admin-access', String(eventId), partyId ?? 'anonymous'] as const;
export const incentiveCampaignQueryKey = (eventId: ID) => ['event-incentive-campaign', String(eventId)] as const;
export const incentiveSummaryQueryKey = (eventId: ID, partyId: string | null | undefined) =>
  ['event-incentive-summary', String(eventId), partyId ?? 'anonymous'] as const;

const isVoucher = (code: string) => classifyPlatformQr(code)?.kind === 'voucher';

/**
 * The event team's scanner. Shown only to the organizer and the event's
 * delegated administrators (the parties the check-in and redemption APIs
 * admit). One scanner reads every QR the platform issues: a ticket is checked
 * in, an incentive voucher is redeemed and a TDF link is offered to open.
 */
export function EventQrScanEntry({ eventId, eventTitle }: Props) {
  const { token, partyId } = useAuth();
  const signedIn = Boolean(token?.trim());
  const router = useRouter();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const accessQuery = useQuery({
    queryKey: eventAdminAccessQueryKey(eventId, partyId),
    queryFn: () => Events.getAdminAccess(eventId),
    enabled: Boolean(signedIn && eventId),
    staleTime: 60_000,
    retry: 1,
  });
  const access = accessQuery?.data;
  const manages = signedIn && (access === 'owner' || access === 'admin');
  const campaignQuery = useQuery({
    queryKey: incentiveCampaignQueryKey(eventId),
    queryFn: () => EventIncentive.getCampaign(eventId),
    enabled: Boolean(manages && eventId),
    staleTime: 60_000,
    retry: 1,
  });
  const campaign = campaignQuery?.data ?? null;
  const summaryQuery = useQuery({
    queryKey: incentiveSummaryQueryKey(eventId, partyId),
    queryFn: () => EventIncentive.getSummary(eventId),
    enabled: Boolean(manages && campaign),
    retry: 1,
  });
  const close = useCallback(() => setOpen(false), []);
  const incentiveText = campaign?.incentiveText ?? null;

  const program = useMemo<ScanProgram>(() => {
    const leaveTo = (go: () => void) => () => {
      setOpen(false);
      go();
    };
    return {
      title: 'Escáner del evento',
      hint: 'Apunta la cámara al QR. Una entrada registra el ingreso y un voucher se canjea, sin tocar nada más. Necesitas conexión a internet.',
      counter: 'Entradas y vouchers registrados en esta sesión',
      closeLabel: 'Cerrar el escáner del evento',
      manualLabel: 'Código de la entrada o del voucher',
      manualPlaceholder: 'TDF-… o TDFV-…',
      manualInvalid: 'Escribe el código tal como aparece en la entrada o en el voucher, sin espacios.',
      manualSubmit: 'Registrar',
      noPermission: 'No tenemos permiso para usar la cámara. Actívalo para escanear, o escribe el código abajo.',
      read: readPlatformQr,
      pending: (code) => {
        const kind = classifyPlatformQr(code)?.kind;
        if (kind === 'voucher') return voucherPendingOutcome(code);
        if (kind === 'ticket') return pendingOutcome(code);
        return { severity: 'info', title: 'Leyendo el QR…' };
      },
      run: async (code) => {
        const qr = classifyPlatformQr(code);
        if (qr?.kind === 'voucher') {
          try {
            const redemption = await EventIncentive.redeem(eventId, qr.code);
            return {
              outcome: voucherAcceptedOutcome(qr.code, redemption.holderName, redemption.incentiveText || incentiveText),
              counted: true,
            };
          } finally {
            void client.invalidateQueries({ queryKey: ['event-incentive-summary', String(eventId)] });
          }
        }
        if (qr?.kind === 'event') {
          if (qr.eventId === String(eventId)) {
            return {
              outcome: {
                severity: 'warning',
                title: 'Es el QR de la página de este evento',
                detail: 'No es una entrada ni un voucher. Pide el QR de la entrada o del voucher.',
              },
              counted: false,
            };
          }
          const route = eventDetailRoute(qr.eventId);
          return {
            outcome: {
              severity: 'warning',
              title: 'Es el QR de otro evento de TDF',
              detail: 'No es una entrada ni un voucher de este evento.',
              action: route ? { label: 'Abrir ese evento', onPress: leaveTo(() => router.push(route as Href)) } : undefined,
            },
            counted: false,
          };
        }
        if (qr?.kind === 'route') {
          const route = qr.route;
          return {
            outcome: {
              severity: 'info',
              title: 'Enlace de TDF',
              detail: 'No es una entrada ni un voucher.',
              action: { label: 'Abrir en la app', onPress: leaveTo(() => router.push(route as Href)) },
            },
            counted: false,
          };
        }
        if (qr?.kind === 'web') {
          const url = qr.url;
          return {
            outcome: {
              severity: 'info',
              title: 'Página de TDF',
              detail: 'No es una entrada ni un voucher.',
              action: { label: 'Abrir en el navegador', onPress: () => void Linking.openURL(url).catch(() => undefined) },
            },
            counted: false,
          };
        }
        const ticketCode = qr?.kind === 'ticket' ? qr.code : code;
        const ticket = await Events.checkInTicket(eventId, ticketCode);
        return { outcome: acceptedOutcome(ticketCode, ticket.holderName), counted: true };
      },
      rejected: (code, err, afterUnconfirmed) =>
        isVoucher(code) ? voucherRejectedOutcome(code, err, afterUnconfirmed) : rejectedOutcome(code, err, afterUnconfirmed),
      unreadable: () => ({
        severity: 'error',
        title: 'Este QR no es de TDF',
        detail: 'Escanea el QR de una entrada o de un voucher, o escribe el código.',
      }),
    };
  }, [client, eventId, incentiveText, router]);

  if (!manages) return null;

  const rows = summaryQuery?.data ?? [];
  const issued = rows.reduce((total, row) => total + row.issued, 0);
  const redeemed = rows.reduce((total, row) => total + row.redeemed, 0);

  return (
    <View style={styles.card}>
      <View style={styles.textBlock}>
        <Text style={styles.title}>Control del evento</Text>
        <Text style={styles.body}>
          {access === 'owner' ? 'Eres el organizador.' : 'Administras este evento.'}{' '}
          {campaign
            ? `Escanea las entradas en la puerta y los vouchers de ${campaign.incentiveText} con el mismo escáner.`
            : 'Escanea los QR en la puerta para registrar el ingreso.'}
        </Text>
      </View>
      {campaign && summaryQuery?.data ? (
        <View style={styles.summary} accessibilityLabel={`Vouchers canjeados: ${redeemed} de ${issued}`}>
          <Text style={styles.summaryTotal}>Vouchers canjeados: {redeemed} de {issued}</Text>
          {rows.map((row) => (
            <Text key={row.action} style={styles.body}>
              {incentiveActionLabel(row.action, campaign.followName)}: {row.redeemed} de {row.issued}
            </Text>
          ))}
        </View>
      ) : campaign && summaryQuery?.isError ? (
        <Text style={styles.body}>No se pudo cargar el conteo de vouchers.</Text>
      ) : null}
      <TouchableOpacity
        style={styles.button}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Escanear QR de entradas y vouchers"
      >
        <MaterialCommunityIcons name="qrcode-scan" size={20} color="#ffffff" />
        <Text style={styles.buttonText}>Escanear QR</Text>
      </TouchableOpacity>
      {open ? <TicketCheckInScanner eventId={eventId} eventTitle={eventTitle} onClose={close} program={program} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: '#ddd6fe',
    backgroundColor: '#f5f3ff',
    borderRadius: 18,
    padding: 16,
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 18,
  },
  textBlock: { gap: 4 },
  title: { fontSize: 16, fontWeight: '700', color: '#3b0764' },
  body: { fontSize: 14, color: '#4c1d95' },
  summary: { gap: 2 },
  summaryTotal: { fontSize: 14, fontWeight: '700', color: '#3b0764' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#7c3aed',
    borderRadius: 10,
    paddingVertical: 12,
    minHeight: 44,
  },
  buttonText: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
});
