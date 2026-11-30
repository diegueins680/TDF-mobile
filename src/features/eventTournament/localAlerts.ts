import { Platform } from 'react-native';

import { loadNativeNotifications } from '../../navigation/nativeNotifications';
import type { TournamentAlert } from './tournamentModel';

/**
 * Alerts raised by the phone itself. The installed binaries carry no remote
 * push capability (no APNs entitlement, no FCM configuration), so the server
 * cannot wake the app. A tournament alert is shown while the app is running
 * and reading the bracket; an event reminder is scheduled on the device and
 * fires even when the app is closed.
 */
const CHANNEL_ID = 'events';

type NotificationsModule = Awaited<ReturnType<typeof loadNativeNotifications>>;

const load = async (): Promise<NotificationsModule | null> => {
  if (Platform.OS === 'web') return null;
  try {
    return await loadNativeNotifications();
  } catch {
    return null;
  }
};

const ensureChannel = async (Notifications: NotificationsModule): Promise<void> => {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Eventos y torneos',
    importance: Notifications.AndroidImportance.HIGH,
  });
};

export type AlertPermission = 'granted' | 'denied' | 'unsupported';

export async function alertPermission(request: boolean): Promise<AlertPermission> {
  const Notifications = await load();
  if (!Notifications) return 'unsupported';
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return 'granted';
    if (!request) return 'denied';
    const asked = await Notifications.requestPermissionsAsync();
    return asked.granted ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

/** Taps open a fixed screen chosen from these two fields, never a URL. */
const alertData = (eventId: number, kind: 'tournament' | 'reminder') => ({ localEventId: eventId, localKind: kind });

let foregroundHandlerInstalled = false;

/**
 * Without a handler, a notification raised while the app is open is not shown.
 * Only this module's own alerts are shown in the foreground; every other
 * notification keeps the previous behavior.
 */
const installForegroundHandler = (Notifications: NotificationsModule) => {
  if (foregroundHandlerInstalled) return;
  foregroundHandlerInstalled = true;
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as Record<string, unknown> | undefined;
      const own = typeof data?.localEventId === 'number';
      return { shouldShowBanner: own, shouldShowList: own, shouldPlaySound: own, shouldSetBadge: false };
    },
  });
};

/** Shows the alerts now. Returns false when the device cannot show them. */
export async function presentTournamentAlerts(eventId: number, alerts: readonly TournamentAlert[]): Promise<boolean> {
  if (alerts.length === 0) return true;
  const Notifications = await load();
  if (!Notifications) return false;
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return false;
    installForegroundHandler(Notifications);
    await ensureChannel(Notifications);
    for (const alert of alerts) {
      await Notifications.scheduleNotificationAsync({
        identifier: `event-${eventId}-tournament-${alert.id}`,
        content: { title: alert.title, body: alert.body, data: alertData(eventId, 'tournament') },
        trigger: Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null,
      });
    }
    return true;
  } catch {
    return false;
  }
}

export type EventReminder = { id: 'eve' | 'day'; at: Date; title: string; body: string };

const HOUR = 60 * 60 * 1000;

/**
 * Two reminders: 20 hours ahead (the evening before an afternoon event) and
 * two hours ahead. Reminders already in the past are skipped.
 */
export function eventReminders(eventTitle: string, startTime: string, venueName: string | null, now = new Date()): EventReminder[] {
  const start = Date.parse(startTime);
  if (!Number.isFinite(start)) return [];
  const where = venueName ? ` en ${venueName}` : '';
  const hour = new Date(start).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });
  const reminders: EventReminder[] = [
    {
      id: 'eve',
      at: new Date(start - 20 * HOUR),
      title: `Mañana: ${eventTitle}`,
      body: `Te esperamos a las ${hour}${where}. Ten tu entrada a la mano.`,
    },
    {
      id: 'day',
      at: new Date(start - 2 * HOUR),
      title: `Hoy: ${eventTitle}`,
      body: `Empieza a las ${hour}${where}. Abre tu entrada para mostrar el código QR.`,
    },
  ];
  return reminders.filter((reminder) => reminder.at.getTime() > now.getTime() + 60 * 1000);
}

/** Replaces this event's reminders on the device. Returns how many are scheduled. */
export async function scheduleEventReminders(
  eventId: number,
  reminders: readonly EventReminder[],
): Promise<number> {
  const Notifications = await load();
  if (!Notifications) return 0;
  try {
    await cancelEventReminders(eventId);
    if (!(await Notifications.getPermissionsAsync()).granted) return 0;
    installForegroundHandler(Notifications);
    await ensureChannel(Notifications);
    for (const reminder of reminders) {
      await Notifications.scheduleNotificationAsync({
        identifier: `event-${eventId}-reminder-${reminder.id}`,
        content: { title: reminder.title, body: reminder.body, data: alertData(eventId, 'reminder') },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: reminder.at,
          ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
        },
      });
    }
    return reminders.length;
  } catch {
    return 0;
  }
}

export async function cancelEventReminders(eventId: number): Promise<void> {
  const Notifications = await load();
  if (!Notifications) return;
  for (const id of ['eve', 'day'] as const) {
    try {
      await Notifications.cancelScheduledNotificationAsync(`event-${eventId}-reminder-${id}`);
    } catch {
      // Nothing was scheduled under this id.
    }
  }
}
