import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { EventIncentive } from '../../api/eventIncentive';
import { Events } from '../../api/events';
import { incentiveActionLabel, voucherScannerWording } from '../../lib/eventIncentiveScan';
import { useAuth } from '../../providers/AuthProvider';
import type { ID } from '../../types';
import { TicketCheckInScanner } from '../tickets/TicketCheckInScanner';
import { eventAdminAccessQueryKey } from '../tickets/TicketDoorCheckInEntry';

type Props = {
  eventId: ID;
  eventTitle?: string | null;
};

export const incentiveCampaignQueryKey = (eventId: ID) => ['event-incentive-campaign', String(eventId)] as const;
export const incentiveSummaryQueryKey = (eventId: ID, partyId: string | null | undefined) =>
  ['event-incentive-summary', String(eventId), partyId ?? 'anonymous'] as const;

/**
 * Voucher redemption on an event that runs an incentive campaign. Shown only
 * to the organizer and the event's delegated administrators.
 */
export function VoucherRedeemEntry({ eventId, eventTitle }: Props) {
  const { token, partyId } = useAuth();
  const signedIn = Boolean(token?.trim());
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
  const summaryKey = incentiveSummaryQueryKey(eventId, partyId);
  const summaryQuery = useQuery({
    queryKey: summaryKey,
    queryFn: () => EventIncentive.getSummary(eventId),
    enabled: Boolean(manages && campaign),
    retry: 1,
  });
  const wording = useMemo(() => voucherScannerWording(campaign?.incentiveText), [campaign?.incentiveText]);
  const redeem = useCallback(async (code: string) => {
    try {
      return { holderName: (await EventIncentive.redeem(eventId, code)).holderName };
    } finally {
      void client.invalidateQueries({ queryKey: ['event-incentive-summary', String(eventId)] });
    }
  }, [client, eventId]);
  const close = useCallback(() => setOpen(false), []);
  if (!manages || !campaign) return null;

  const rows = summaryQuery?.data ?? [];
  const issued = rows.reduce((total, row) => total + row.issued, 0);
  const redeemed = rows.reduce((total, row) => total + row.redeemed, 0);

  return (
    <View style={styles.card}>
      <View style={styles.textBlock}>
        <Text style={styles.title}>Canje de vouchers</Text>
        <Text style={styles.body}>
          Cada voucher vale por {campaign.incentiveText}. Escanea el QR del invitado antes de entregarlo.
        </Text>
      </View>
      {summaryQuery?.data ? (
        <View style={styles.summary} accessibilityLabel={`Vouchers canjeados: ${redeemed} de ${issued}`}>
          <Text style={styles.summaryTotal}>Canjeados: {redeemed} de {issued}</Text>
          {rows.map((row) => (
            <Text key={row.action} style={styles.summaryRow}>
              {incentiveActionLabel(row.action, campaign.followName)}: {row.redeemed} de {row.issued}
            </Text>
          ))}
        </View>
      ) : summaryQuery?.isError ? (
        <Text style={styles.summaryRow}>No se pudo cargar el conteo de vouchers.</Text>
      ) : null}
      <TouchableOpacity
        style={styles.button}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Escanear vouchers"
      >
        <MaterialCommunityIcons name="qrcode-scan" size={20} color="#ffffff" />
        <Text style={styles.buttonText}>Escanear vouchers</Text>
      </TouchableOpacity>
      {open ? (
        <TicketCheckInScanner
          eventId={eventId}
          eventTitle={eventTitle}
          onClose={close}
          onCode={redeem}
          wording={wording}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: '#a7f3d0',
    backgroundColor: '#ecfdf5',
    borderRadius: 18,
    padding: 16,
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 18,
  },
  textBlock: { gap: 4 },
  title: { fontSize: 16, fontWeight: '700', color: '#064e3b' },
  body: { fontSize: 14, color: '#065f46' },
  summary: { gap: 2 },
  summaryTotal: { fontSize: 14, fontWeight: '700', color: '#064e3b' },
  summaryRow: { fontSize: 14, color: '#065f46' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#047857',
    borderRadius: 10,
    paddingVertical: 12,
    minHeight: 44,
  },
  buttonText: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
});
