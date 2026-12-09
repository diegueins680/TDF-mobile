import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';

import { Events } from '../../api/events';
import { useAuth } from '../../providers/AuthProvider';
import type { ID } from '../../types';
import { TicketCheckInScanner } from './TicketCheckInScanner';

type Props = {
  eventId: ID;
  eventTitle?: string | null;
};

export const eventAdminAccessQueryKey = (eventId: ID, partyId: string | null | undefined) =>
  ['event-admin-access', String(eventId), partyId ?? 'anonymous'] as const;

/**
 * Door scanner entry on an event. Shown only to the organizer and the event's
 * delegated administrators (the same parties the check-in API admits).
 */
export function TicketDoorCheckInEntry({ eventId, eventTitle }: Props) {
  const { token, partyId } = useAuth();
  const signedIn = Boolean(token?.trim());
  const [open, setOpen] = useState(false);
  const accessQuery = useQuery({
    queryKey: eventAdminAccessQueryKey(eventId, partyId),
    queryFn: () => Events.getAdminAccess(eventId),
    enabled: Boolean(signedIn && eventId),
    staleTime: 60_000,
    retry: 1,
  });
  const close = useCallback(() => setOpen(false), []);
  const access = accessQuery?.data;
  if (!signedIn || (access !== 'owner' && access !== 'admin')) return null;

  return (
    <View style={styles.card}>
      <View style={styles.textBlock}>
        <Text style={styles.title}>Control de entradas</Text>
        <Text style={styles.body}>
          {access === 'owner' ? 'Eres el organizador.' : 'Administras este evento.'} Escanea los QR en la puerta para registrar el ingreso.
        </Text>
      </View>
      <TouchableOpacity
        style={styles.button}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Escanear entradas en la puerta"
      >
        <MaterialCommunityIcons name="qrcode-scan" size={20} color="#ffffff" />
        <Text style={styles.buttonText}>Escanear entradas</Text>
      </TouchableOpacity>
      {open ? <TicketCheckInScanner eventId={eventId} eventTitle={eventTitle} onClose={close} /> : null}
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
