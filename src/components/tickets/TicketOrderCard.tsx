import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import type { EventTicket, EventTicketOrder } from '../../types';
import {
  formatTicketDateTime,
  formatTicketMoney,
  ticketOrderStatusLabel,
  ticketStatusLabel,
} from '../../lib/tickets';
import { useAppTheme } from '../../theme/ThemeProvider';
import { useOptionalUserSettings } from '../../providers/UserSettingsProvider';
import { formatEventMoment } from '../../lib/time';
import type { TicketWalletEvent } from '../../lib/ticketWalletCache';

type Props = {
  order: EventTicketOrder;
  eventTitle?: string | null;
  /** When and where the event happens; shown instead of only the purchase time. */
  event?: TicketWalletEvent | null;
};

// Door scanners need contrast and size: the code is always black on white with
// a white quiet zone, whatever the app theme is.
const QR_FOREGROUND = '#000000';
const QR_BACKGROUND = '#ffffff';
const QR_MIN_SIZE = 200;
const QR_MAX_SIZE = 280;
const QR_QUIET_ZONE = 16;
// Screen, card and credential paddings around the code on the wallet screen.
const QR_HORIZONTAL_CHROME = 2 * (16 + 14 + 12 + QR_QUIET_ZONE);

export const ticketQrSize = (windowWidth: number): number =>
  Math.round(Math.max(QR_MIN_SIZE, Math.min(QR_MAX_SIZE, windowWidth - QR_HORIZONTAL_CHROME)));

export const useEventMomentLabel = (event?: TicketWalletEvent | null): string | null => {
  const settings = useOptionalUserSettings();
  if (!event?.startTime) return null;
  return formatEventMoment(event.startTime, {
    locale: settings?.locale,
    eventTimeZone: event.timezone,
    userTimeZone: settings?.timezone,
    style: 'longDateTime',
    fallback: '',
  }) || null;
};

export function TicketCredential({ ticket, title, event }: { ticket: EventTicket; title: string; event?: TicketWalletEvent | null }) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const eventMoment = useEventMomentLabel(event);
  const eventLine = [eventMoment, event?.venueName].filter(Boolean).join(' · ');
  return (
    <View
      style={[styles.ticket, { backgroundColor: colors.surfaceMuted }]}
      accessible
      accessibilityLabel={`${title}${eventLine ? `, ${eventLine}` : ''}, código ${ticket.code}, ${ticketStatusLabel(ticket.status)}`}
    >
      <View style={styles.qrFrame} testID="ticket-qr-frame">
        <QRCode value={ticket.code} size={ticketQrSize(width)} backgroundColor={QR_BACKGROUND} color={QR_FOREGROUND} />
      </View>
      <View style={styles.ticketCopy}>
        <Text style={[styles.ticketIndex, { color: colors.actionPrimary }]}>{title}</Text>
        {eventLine ? <Text style={[styles.ticketStatus, { color: colors.textSecondary }]}>{eventLine}</Text> : null}
        <Text style={[styles.ticketCode, { color: colors.textPrimary }]} selectable>{ticket.code}</Text>
        <Text style={[styles.ticketStatus, { color: colors.textSecondary }]}>{ticketStatusLabel(ticket.status)}</Text>
      </View>
    </View>
  );
}

export function TicketOrderCard({ order, eventTitle, event }: Props) {
  const { colors } = useAppTheme();
  const timestamp = order.purchasedAt ?? order.createdAt;
  const eventMoment = useEventMomentLabel(event);
  const activeTickets = order.tickets.filter((ticket) =>
    ['issued', 'checked_in', 'checkedin'].includes(ticket.status.trim().toLowerCase()),
  );

  const statusStyle = (status: string) => {
    switch (status.trim().toLowerCase()) {
      case 'paid':
        return { backgroundColor: colors.surfaceMuted };
      case 'pending':
        return { backgroundColor: colors.warningSurface };
      case 'cancelled':
      case 'canceled':
      case 'refunded':
        return { backgroundColor: colors.surfaceMuted };
      default:
        return { backgroundColor: colors.warningSurface };
    }
  };

  return (
    <View style={[styles.card, { borderColor: colors.borderSubtle, backgroundColor: colors.surface }]} accessibilityLabel={`Orden ${ticketOrderStatusLabel(order.status)}`}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          {eventTitle ? <Text style={[styles.eventTitle, { color: colors.textPrimary }]}>{eventTitle}</Text> : null}
          <Text style={[styles.summary, { color: colors.textSecondary }]}>
            {order.quantity} {order.quantity === 1 ? 'entrada' : 'entradas'} ·{' '}
            {formatTicketMoney(order.amountCents, order.currency)}
          </Text>
          {eventMoment ? <Text style={[styles.eventMoment, { color: colors.textPrimary }]}>{eventMoment}</Text> : null}
          {event?.venueName ? <Text style={[styles.date, { color: colors.textSecondary }]}>{event.venueName}</Text> : null}
          {timestamp ? (
            <Text style={[styles.date, { color: colors.textSecondary }]}>Compra: {formatTicketDateTime(timestamp)}</Text>
          ) : null}
        </View>
        <View style={[styles.status, statusStyle(order.status)]}>
          <Text style={[styles.statusText, { color: colors.textSecondary }]}>{ticketOrderStatusLabel(order.status)}</Text>
        </View>
      </View>

      {order.status.trim().toLowerCase() === 'pending' ? (
        <View style={[styles.processingBox, { backgroundColor: colors.warningSurface }]} accessibilityRole="alert">
          <Text style={[styles.processingTitle, { color: colors.warningBorder }]}>Estamos verificando la orden</Text>
          <Text style={[styles.processingText, { color: colors.warningBorder }]}>
            Confirmaremos el estado con el proveedor de pago. No vuelvas a pagar mientras esta orden esté procesando.
          </Text>
        </View>
      ) : null}

      {activeTickets.length > 0 ? (
        <View style={styles.ticketList}>
          {activeTickets.map((ticket, index) => (
            <TicketCredential key={ticket.id} ticket={ticket} title={`Entrada ${index + 1}`} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 14,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  headerCopy: { flex: 1, gap: 3 },
  eventTitle: { fontSize: 16, fontWeight: '800' },
  summary: { fontSize: 14, fontWeight: '700' },
  date: { fontSize: 12 },
  eventMoment: { fontSize: 13, fontWeight: '700' },
  status: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  statusText: { fontSize: 12, fontWeight: '800' },
  processingBox: { borderRadius: 12, padding: 12, gap: 4 },
  processingTitle: { fontWeight: '800' },
  processingText: { fontSize: 12, lineHeight: 18 },
  ticketList: { gap: 12 },
  ticket: {
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    gap: 12,
  },
  qrFrame: { backgroundColor: QR_BACKGROUND, padding: QR_QUIET_ZONE, borderRadius: 12 },
  ticketCopy: { alignSelf: 'stretch', alignItems: 'center', gap: 5 },
  ticketIndex: { fontSize: 12, fontWeight: '900', letterSpacing: 0.8 },
  ticketCode: { fontSize: 17, fontWeight: '900', textAlign: 'center' },
  ticketStatus: { fontSize: 12 },
});
