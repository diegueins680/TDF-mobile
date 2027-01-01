import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';

import { Events } from '../src/api/events';
import { TicketCredential, TicketOrderCard } from '../src/components/tickets/TicketOrderCard';
import { useAnalytics } from '../src/analytics/AnalyticsProvider';
import { useAuth } from '../src/providers/AuthProvider';
import { useOptionalUserSettings } from '../src/providers/UserSettingsProvider';
import { useAppTheme } from '../src/theme/ThemeProvider';
import {
  buildTicketWalletSnapshot,
  loadTicketWallet,
  saveTicketWallet,
  type TicketWalletEvent,
  type TicketWalletSnapshot,
} from '../src/lib/ticketWalletCache';
import type { EventTicket, SocialEvent } from '../src/types';

const eventSummary = (event: SocialEvent | undefined): TicketWalletEvent | null => (event ? {
  title: event.title,
  startTime: event.startTime,
  timezone: event.timezone ?? null,
  venueName: event.venue?.name ?? null,
} : null);

const NO_HELD_TICKETS: EventTicket[] = [];

export default function MyTicketsScreen() {
  const english = useOptionalUserSettings()?.locale?.startsWith('en') ?? false;
  const router = useRouter();
  const analytics = useAnalytics();
  const { colors } = useAppTheme();
  const { token, partyId, sessionEpoch, loading: authLoading } = useAuth();
  const pendingPollStartedAt = useRef<number | null>(null);
  const [savedWallet, setSavedWallet] = useState<TicketWalletSnapshot | null>(null);
  const [savedWalletRead, setSavedWalletRead] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const ordersQuery = useQuery({
    queryKey: ['my-ticket-orders', sessionEpoch],
    queryFn: () => Events.listMyTicketOrders(),
    enabled: Boolean(token?.trim()),
    refetchInterval: (query) => {
      const orders = query.state.data;
      if (!orders?.some((order) => order.status.toLowerCase() === 'pending')) {
        pendingPollStartedAt.current = null;
        return false;
      }
      const startedAt = pendingPollStartedAt.current ?? Date.now();
      pendingPollStartedAt.current = startedAt;
      const elapsed = Date.now() - startedAt;
      if (elapsed >= 2 * 60 * 1000) return false;
      if (elapsed >= 60 * 1000) return 15000;
      if (elapsed >= 15 * 1000) return 5000;
      return 2000;
    },
  });

  const heldQuery = useQuery({
    queryKey: ['my-held-tickets', sessionEpoch],
    queryFn: () => Events.listMyTickets(),
    enabled: Boolean(token?.trim()),
  });

  const eventsQuery = useQuery({
    queryKey: ['my-ticket-events', sessionEpoch],
    enabled: Boolean(token?.trim()) && Boolean(ordersQuery.data?.length || heldQuery.data?.length),
    queryFn: () => Events.list({ limit: 500 }),
  });

  // The wallet saved on this phone belongs to one account; it is re-read whenever the session changes.
  useEffect(() => {
    let active = true;
    setSavedWallet(null);
    setSavedWalletRead(false);
    if (!token?.trim()) return undefined;
    // Without signal the account cannot be looked up; the session that saved the wallet may still open it.
    void loadTicketWallet(partyId, token).then((wallet) => {
      if (!active) return;
      setSavedWallet(wallet);
      setSavedWalletRead(true);
    });
    return () => { active = false; };
  }, [partyId, sessionEpoch, token]);

  const liveEventById = useMemo(
    () => new Map<string, SocialEvent>((eventsQuery.data ?? []).map((event) => [String(event.id), event])),
    [eventsQuery.data],
  );

  // Without a fresh answer from the server, fall back to what was saved on the phone.
  const showingSaved = !ordersQuery.data && Boolean(savedWallet);
  const hasAnyOrders = Boolean(ordersQuery.data) || Boolean(savedWallet);
  const offline = ordersQuery.isError && hasAnyOrders;
  const orders = ordersQuery.data ?? savedWallet?.orders ?? [];
  const heldTickets = heldQuery.data ?? (heldQuery.isError || showingSaved ? savedWallet?.heldTickets : undefined) ?? [];
  const eventFor = (eventId: string): TicketWalletEvent | null =>
    eventSummary(liveEventById.get(String(eventId))) ?? savedWallet?.events[String(eventId)] ?? null;
  const purchaseTicketIds = new Set(orders.flatMap((order) => order.tickets.map((ticket) => ticket.id)));
  const additionalTickets = heldTickets.filter((ticket) =>
    !purchaseTicketIds.has(ticket.id) && ['issued', 'checked_in', 'checkedin'].includes(ticket.status),
  );
  const heldUnavailable = heldQuery.isError && !savedWallet;

  // Event details already saved seed the next save without retriggering it.
  const savedEventsRef = useRef<Record<string, TicketWalletEvent>>({});
  useEffect(() => {
    savedEventsRef.current = savedWallet?.events ?? {};
  }, [savedWallet]);

  // Keep the last good answer on the phone so the codes open at the door without signal.
  // The purchases are what open the door. When the list of tickets held in the
  // person's name cannot be read, save the purchases anyway and keep the held
  // tickets already on the phone; that needs the saved wallet to be read first.
  const ordersData = ordersQuery.data;
  const heldData = heldQuery.data ?? (heldQuery.isError && savedWalletRead ? savedWallet?.heldTickets ?? NO_HELD_TICKETS : undefined);
  const eventsSettled = !eventsQuery.isLoading;
  useEffect(() => {
    if (!partyId || !ordersData || !heldData || !eventsSettled) return;
    const events: Record<string, TicketWalletEvent> = { ...savedEventsRef.current };
    liveEventById.forEach((event, id) => {
      const summary = eventSummary(event);
      if (summary) events[id] = summary;
    });
    const snapshot = buildTicketWalletSnapshot(ordersData, heldData, events);
    void saveTicketWallet(partyId, snapshot, token);
  }, [eventsSettled, heldData, liveEventById, ordersData, partyId, token]);

  React.useEffect(() => {
    analytics.screen('My tickets');
  }, [analytics]);

  React.useEffect(() => {
    if (!authLoading && !token?.trim()) {
      router.replace({ pathname: '/auth', params: { returnTo: '/tickets' } });
    }
  }, [authLoading, router, token]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([ordersQuery.refetch(), heldQuery.refetch(), eventsQuery.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };

  if (authLoading || !token?.trim()) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]}>
        <View style={[styles.stateBox, { backgroundColor: colors.surface }]}>
          <ActivityIndicator size="large" color={colors.actionPrimary} accessibilityLabel={english ? 'Opening sign-in' : 'Abriendo inicio de sesión'} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.borderSubtle }]}>
        <TouchableOpacity
          style={styles.headerButton}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={english ? 'Back' : 'Volver'}
          hitSlop={8}
        >
          <MaterialCommunityIcons name="arrow-left" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]} accessibilityRole="header">{english ? 'My tickets' : 'Mis entradas'}</Text>
        <View style={styles.headerButton} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={colors.actionPrimary}
            colors={colors.actionPrimary ? [colors.actionPrimary] : undefined}
          />
        )}
      >
        <View style={styles.contentColumn}>
          <View style={[styles.intro, { backgroundColor: colors.selected, borderColor: colors.borderSubtle }]}>
            <View style={[styles.introIcon, { backgroundColor: colors.surface }]}>
              <MaterialCommunityIcons name="ticket-confirmation" size={30} color={colors.actionPrimary} />
            </View>
            <View style={styles.introCopy}>
              <Text style={[styles.introTitle, { color: colors.textPrimary }]}>{english ? 'Your tickets, always at hand' : 'Tus entradas, siempre a mano'}</Text>
              <Text style={[styles.introText, { color: colors.textSecondary }]}>{english ? 'Show the QR code when you arrive at the event.' : 'Presenta el código QR al llegar al evento.'}</Text>
            </View>
          </View>

          {offline ? (
            <View
              style={[styles.offlineBanner, { backgroundColor: colors.warningSurface, borderColor: colors.warningBorder }]}
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
            >
              <MaterialCommunityIcons name="wifi-off" size={20} color={colors.warningBorder} />
              <View style={styles.introCopy}>
                <Text style={[styles.offlineText, { color: colors.textPrimary }]}>{english ? 'Offline: showing your saved tickets' : 'Sin conexión: mostrando tus entradas guardadas'}</Text>
                <TouchableOpacity
                  style={styles.inlineAction}
                  onPress={() => void handleRefresh()}
                  accessibilityRole="button"
                  hitSlop={8}
                >
                  <Text style={[styles.retryButtonText, { color: colors.actionPrimary }]}>{english ? 'Retry' : 'Reintentar'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : showingSaved ? (
            <Text style={[styles.stateText, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
              {english ? 'Updating your tickets…' : 'Actualizando tus entradas…'}
            </Text>
          ) : null}

          {additionalTickets.map((ticket) => {
            const event = eventFor(ticket.eventId);
            return (
              <TicketCredential
                key={ticket.id}
                ticket={ticket}
                title={event?.title ?? (english ? 'Ticket in your name' : 'Entrada a tu nombre')}
                event={event}
              />
            );
          })}
          {heldUnavailable ? (
            <TouchableOpacity
              style={[styles.retryButton, { borderColor: colors.actionPrimary }]}
              accessibilityRole="button"
              onPress={() => void heldQuery.refetch()}
            >
              <Text style={[styles.retryButtonText, { color: colors.actionPrimary }]}>{english ? 'Retry loading tickets in your name' : 'Reintentar cargar entradas a tu nombre'}</Text>
            </TouchableOpacity>
          ) : null}

          {!showingSaved && (ordersQuery.isLoading || (heldQuery.isLoading && orders.length === 0)) ? (
            <View style={[styles.stateBox, { backgroundColor: colors.surface }]}>
              <ActivityIndicator size="large" color={colors.actionPrimary} accessibilityLabel={english ? 'Loading my tickets' : 'Cargando mis entradas'} />
              <Text style={[styles.stateText, { color: colors.textSecondary }]}>{english ? 'Loading your tickets…' : 'Cargando tus entradas…'}</Text>
            </View>
          ) : ordersQuery.isError && !hasAnyOrders ? (
            <View style={[styles.stateBox, { backgroundColor: colors.surface }]} accessibilityRole="alert">
              <MaterialCommunityIcons name="alert-circle-outline" size={34} color={colors.danger} />
              <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>{english ? 'We couldn’t load your tickets' : 'No pudimos cargar tus entradas'}</Text>
              <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                {english
                  ? 'Check your connection and try again. Once they load, we’ll save them on this phone so you can see them offline.'
                  : 'Comprueba tu conexión y vuelve a intentarlo. Cuando carguen, las guardaremos en este teléfono para mostrarlas sin conexión.'}
              </Text>
              <TouchableOpacity
                style={[styles.retryButton, { borderColor: colors.actionPrimary }]}
                onPress={() => void ordersQuery.refetch()}
                accessibilityRole="button"
              >
                <Text style={[styles.retryButtonText, { color: colors.actionPrimary }]}>{english ? 'Retry' : 'Reintentar'}</Text>
              </TouchableOpacity>
            </View>
          ) : orders.length === 0 && additionalTickets.length === 0 && !heldUnavailable ? (
            <View style={[styles.stateBox, { backgroundColor: colors.surface }]}>
              <MaterialCommunityIcons name="ticket-outline" size={42} color={colors.textSecondary} />
              <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>{english ? 'You don’t have tickets yet' : 'Aún no tienes entradas'}</Text>
              <Text style={[styles.stateText, { color: colors.textSecondary }]}>{english ? 'Browse upcoming events and find your next plan.' : 'Explora los próximos eventos y encuentra tu siguiente plan.'}</Text>
              <TouchableOpacity
                style={[styles.primaryButton, { backgroundColor: colors.actionPrimary }]}
                onPress={() => router.replace('/(tabs)/events')}
                accessibilityRole="button"
              >
                <Text style={[styles.primaryButtonText, { color: colors.actionPrimaryContrast }]}>{english ? 'Browse events' : 'Explorar eventos'}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.orderList}>
              {orders.map((order) => {
                const event = eventFor(order.eventId);
                const liveEvent = liveEventById.get(String(order.eventId));
                return (
                  <View key={order.id} style={[styles.orderGroup, { backgroundColor: colors.surface }]}>
                    <TicketOrderCard order={order} eventTitle={event?.title ?? (english ? 'TDF event' : 'Evento TDF')} event={event} />
                    {liveEvent ? (
                      <TouchableOpacity
                        style={[styles.eventButton, { borderTopColor: colors.borderSubtle }]}
                        onPress={() => router.push({ pathname: '/eventDetail', params: { eventId: String(liveEvent.id) } })}
                        accessibilityRole="button"
                        accessibilityLabel={english ? `View details for ${liveEvent.title}` : `Ver detalles de ${liveEvent.title}`}
                      >
                        <Text style={[styles.eventButtonText, { color: colors.actionPrimary }]}>{english ? 'View event' : 'Ver evento'}</Text>
                        <MaterialCommunityIcons name="arrow-right" size={18} color={colors.actionPrimary} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// Colours come from the theme at render time; these are layout only.
const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    minHeight: 58,
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '900' },
  scrollContent: { padding: 16, paddingBottom: 32 },
  contentColumn: { width: '100%', maxWidth: 680, alignSelf: 'center', gap: 16 },
  intro: {
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  introIcon: {
    width: 52,
    height: 52,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  introCopy: { flex: 1, gap: 3 },
  introTitle: { fontSize: 18, fontWeight: '900' },
  introText: { fontSize: 12, lineHeight: 18 },
  offlineBanner: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  offlineText: { fontSize: 14, fontWeight: '800', lineHeight: 20 },
  inlineAction: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  stateBox: {
    minHeight: 300,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  stateTitle: { fontSize: 17, fontWeight: '900', textAlign: 'center' },
  stateText: { fontSize: 13, lineHeight: 19, textAlign: 'center' },
  orderList: { gap: 16 },
  orderGroup: { borderRadius: 16, overflow: 'hidden' },
  eventButton: {
    minHeight: 48,
    borderTopWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  eventButtonText: { fontSize: 13, fontWeight: '900' },
  retryButton: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  retryButtonText: { fontWeight: '900' },
  primaryButton: {
    minHeight: 48,
    borderRadius: 13,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 5,
  },
  primaryButtonText: { fontWeight: '900' },
});
