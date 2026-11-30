import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';

import { Events } from '../../api/events';
import { alertPermission, cancelEventReminders, eventReminders, scheduleEventReminders } from './localAlerts';
import { eventFoodNotes, eventProgram, SUITS, type FiestaPalette } from './eventProgram';
import { loadRemindersEnabled, saveRemindersEnabled } from './tournamentStorage';

type Props = {
  eventId: number;
  title: string;
  description?: string | null;
  startTime: string;
  venueName?: string | null;
  city?: string | null;
  palette: FiestaPalette;
  authenticated: boolean;
  hasTournament: boolean;
  onTickets: () => void;
  onMyTicket: () => void;
  onTournament: () => void;
};

/** The event at a glance: what happens when, how to get there, and one tap to each thing. */
export function EventHubPanel(props: Props) {
  const { eventId, title, description, startTime, venueName, city, palette, authenticated, hasTournament } = props;
  const program = useMemo(() => eventProgram(description), [description]);
  const food = useMemo(() => eventFoodNotes(description), [description]);

  const orders = useQuery({
    queryKey: ['my-ticket-orders'],
    queryFn: () => Events.listMyTicketOrders(),
    enabled: authenticated,
    staleTime: 60_000,
  });
  const holdsTicket = (orders.data ?? []).some((order) => String(order.eventId) === String(eventId) && order.status === 'paid');

  const openMap = () => {
    const query = encodeURIComponent([venueName, city].filter(Boolean).join(', '));
    void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${query}`);
  };

  return (
    <View testID="eventHubPanel" style={[styles.panel, { backgroundColor: palette.paper }]}>
      <View style={styles.tiles}>
        <Tile icon="🎟️" label="Entradas" onPress={props.onTickets} palette={palette} color={palette.primary} testID="hubTickets" />
        {authenticated ? <Tile icon="📱" label="Mi entrada" onPress={props.onMyTicket} palette={palette} color={palette.accent} testID="hubMyTicket" /> : null}
        {venueName ? <Tile icon="📍" label="Cómo llegar" onPress={openMap} palette={palette} color={palette.accent} testID="hubMap" /> : null}
        {hasTournament ? <Tile icon={SUITS[1]} label="Torneo" onPress={props.onTournament} palette={palette} color={palette.gold} dark testID="hubTournament" /> : null}
      </View>

      {program.length > 0 ? (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.heading, { color: palette.ink }]}>Programa</Text>
          {program.map((slot, index) => (
            <View key={`${slot.time}-${index}`} style={styles.slot} accessible accessibilityLabel={`${slot.time}, ${slot.text}`}>
              <View style={styles.rail}>
                <View style={[styles.dot, { backgroundColor: index % 2 === 0 ? palette.primary : palette.accent }]} />
                {index < program.length - 1 ? <View style={[styles.line, { backgroundColor: palette.muted }]} /> : null}
              </View>
              <Text style={[styles.time, { color: palette.primary }]}>{slot.time}</Text>
              <Text style={[styles.slotText, { color: palette.ink }]}>{slot.text}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {food ? (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.heading, { color: palette.ink }]}>🍽️ Comida y bebida</Text>
          <Text style={[styles.body, { color: palette.ink }]}>{food}</Text>
        </View>
      ) : null}

      {holdsTicket ? (
        <ReminderSwitch eventId={eventId} title={title} startTime={startTime} venueName={venueName ?? null} palette={palette} />
      ) : null}
    </View>
  );
}

function Tile({ icon, label, onPress, palette, color, dark, testID }: {
  icon: string; label: string; onPress: () => void; palette: FiestaPalette; color: string; dark?: boolean; testID: string;
}) {
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[styles.tile, { backgroundColor: color }]}>
      <Text style={styles.tileIcon}>{icon}</Text>
      <Text style={[styles.tileLabel, { color: dark ? palette.ink : '#FFFFFF' }]}>{label}</Text>
    </Pressable>
  );
}

function ReminderSwitch({ eventId, title, startTime, venueName, palette }: {
  eventId: number; title: string; startTime: string; venueName: string | null; palette: FiestaPalette;
}) {
  const [enabled, setEnabled] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void loadRemindersEnabled(eventId).then(setEnabled);
  }, [eventId]);

  // Keep the device's reminders in step with the event time.
  useEffect(() => {
    if (enabled) void scheduleEventReminders(eventId, eventReminders(title, startTime, venueName));
  }, [enabled, eventId, startTime, title, venueName]);

  const toggle = async () => {
    if (enabled) {
      setEnabled(false);
      void saveRemindersEnabled(eventId, false);
      await cancelEventReminders(eventId);
      setNotice(null);
      return;
    }
    const permission = await alertPermission(true);
    if (permission !== 'granted') {
      setNotice(permission === 'denied' ? 'Activa las notificaciones de TDF Records en los ajustes del teléfono.' : 'Este dispositivo no admite recordatorios.');
      return;
    }
    const count = await scheduleEventReminders(eventId, eventReminders(title, startTime, venueName));
    setEnabled(count > 0);
    void saveRemindersEnabled(eventId, count > 0);
    setNotice(count > 0 ? 'Te recordaremos la víspera y el mismo día.' : 'El evento ya está muy cerca para programar recordatorios.');
  };

  return (
    <Pressable
      testID="hubReminders"
      onPress={() => void toggle()}
      accessibilityRole="switch"
      accessibilityState={{ checked: enabled }}
      style={[styles.reminder, { borderColor: palette.accent, backgroundColor: enabled ? palette.accent : palette.paperRaised }]}
    >
      <Text style={[styles.reminderText, { color: enabled ? palette.accentContrast : palette.accent }]}>
        {enabled ? '🔔 Recordatorio activado' : '🔔 Recordarme el evento'}
      </Text>
      {notice ? <Text style={[styles.reminderNote, { color: enabled ? palette.accentContrast : palette.muted }]}>{notice}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: 24, padding: 14, gap: 16 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '45%', minHeight: 84, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 8 },
  tileIcon: { fontSize: 30 },
  tileLabel: { fontSize: 17, fontWeight: '900' },
  section: { gap: 8 },
  heading: { fontSize: 21, fontWeight: '900' },
  slot: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 46 },
  rail: { width: 16, alignItems: 'center', alignSelf: 'stretch' },
  dot: { width: 16, height: 16, borderRadius: 8, marginTop: 3 },
  line: { width: 2, flex: 1, opacity: 0.4, marginTop: 2 },
  time: { fontSize: 18, fontWeight: '900', width: 58 },
  slotText: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 22 },
  reminder: { borderRadius: 16, borderWidth: 2, padding: 14, gap: 4, minHeight: 56, justifyContent: 'center' },
  reminderText: { fontSize: 17, fontWeight: '900', textAlign: 'center' },
  reminderNote: { fontSize: 14, textAlign: 'center' },
});
