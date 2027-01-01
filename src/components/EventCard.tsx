import React, { memo, useState } from 'react';
import { View, Text, Image, StyleSheet, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';

import { useAnalytics } from '../analytics/AnalyticsProvider';
import { formatTicketMoney, isEventTicketPurchaseEligible } from '../lib/tickets';
import { formatEventMoment } from '../lib/time';
import type { SocialEvent } from '../types';
import { useUserSettings } from '../providers/UserSettingsProvider';
import { useAppTheme } from '../theme/ThemeProvider';
import { eventExperienceLanguage, savedEventCopy } from '../localization/eventExperienceCopy';

type Props = {
  event: SocialEvent;
  onPress?: () => void;
  saved?: boolean;
  onToggleSaved?: () => void;
  saveStatus?: 'ready' | 'loading' | 'updating' | 'unavailable';
  saveDisabled?: boolean;
};

function EventCardComponent({ event, onPress, saved = false, onToggleSaved, saveDisabled = false, saveStatus = saveDisabled ? 'updating' : 'ready' }: Props) {
  const router = useRouter();
  const analytics = useAnalytics();
  const { locale, timezone } = useUserSettings();
  const savedCopy = savedEventCopy[eventExperienceLanguage(locale)];
  const english = eventExperienceLanguage(locale) === 'en';
  const { colors } = useAppTheme();
  const [imageError, setImageError] = useState(false);

  const handlePress = () => {
    if (onPress) {
      onPress();
    } else {
      router.push({ pathname: '/eventDetail', params: { eventId: String(event.id) } });
    }
  };

  const startDate = new Date(event.startTime);
  const endDate = event.endTime ? new Date(event.endTime) : null;
  const zone = { locale, eventTimeZone: event.timezone, userTimeZone: timezone };
  const startLabel = formatEventMoment(startDate, zone);
  const formatDay = (value: Date) => formatEventMoment(value, { ...zone, style: 'date' });
  // A night that runs past midnight is still one date for the reader; only
  // events lasting a day or more show where they end.
  const isSameDay = !endDate
    || formatDay(startDate) === formatDay(endDate)
    || endDate.getTime() - startDate.getTime() < 24 * 60 * 60 * 1000;

  const a11yLabel = `${event.title}, ${startLabel}${event.venue ? ` ${english ? 'at' : 'en'} ${event.venue.name}` : ''}`;
  const hasTicketAction =
    Boolean(event.ticketUrl) ||
    isEventTicketPurchaseEligible(event);

  const handleTicketPress = () => {
    analytics.capture('ticket_cta_tapped', { event_id: String(event.id), source: 'event_card' });
    router.push({ pathname: '/ticketCheckout', params: { eventId: String(event.id) } });
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.surface }]}>
      <TouchableOpacity onPress={handlePress} accessibilityRole="button" accessibilityLabel={a11yLabel}>
        {event.imageUrl && !imageError ? (
          <Image source={{ uri: event.imageUrl }} style={[styles.image, { backgroundColor: colors.canvas }]} onError={() => setImageError(true)} />
        ) : null}
        {(!event.imageUrl || imageError) && (
          <View style={[styles.image, styles.imagePlaceholder, { backgroundColor: colors.canvas }]}>
            <Text style={styles.fallbackIcon}>📅</Text>
          </View>
        )}

        <View style={styles.content}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{event.title}</Text>

          <View style={styles.meta}>
            <Text style={[styles.date, { color: colors.textSecondary }]}>
              {startLabel}
              {endDate && !isSameDay && ` - ${formatDay(endDate)}`}
            </Text>
            {event.venue && <Text style={[styles.venue, { color: colors.textSecondary }]}>{event.venue.name}</Text>}
          </View>

          {event.artists && event.artists.length > 0 && (
            <View style={styles.artists}>
              <Text style={[styles.artistsLabel, { color: colors.textSecondary }]}>{english ? 'Artists:' : 'Artistas:'}</Text>
              <Text style={[styles.artistsList, { color: colors.textPrimary }]}>
                {event.artists.map(a => a.name).join(', ')}
              </Text>
            </View>
          )}

          {(typeof event.ticketPrice === 'number' || event.rsvpCount > 0) ? (
          <View style={[styles.footer, { borderTopColor: colors.borderSubtle }]}>
            {typeof event.ticketPrice === 'number' && (
              <View>
                {event.ticketPrice > 0 ? <Text style={[styles.priceEyebrow, { color: colors.actionPrimary }]}>DESDE</Text> : null}
                <Text style={[styles.price, { color: colors.actionPrimary }]}>
                  {event.ticketPrice === 0
                    ? 'Gratis'
                    : formatTicketMoney(Math.round(event.ticketPrice * 100), event.currency ?? 'USD', locale)}
                </Text>
              </View>
            )}
            {event.rsvpCount > 0 ? (
              <View style={styles.stats}>
                <Text style={[styles.stat, { color: colors.textSecondary }]}>
                  {event.rsvpCount === 1 ? '1 asiste' : `${event.rsvpCount} asisten`}
                </Text>
              </View>
            ) : null}
          </View>
          ) : null}
        </View>
      </TouchableOpacity>

      {hasTicketAction ? (
        <View style={styles.ticketActionRow}>
          <TouchableOpacity
            style={[styles.ticketButton, { backgroundColor: colors.actionPrimary }]}
            onPress={handleTicketPress}
            accessibilityRole="button"
            accessibilityLabel={english ? `View tickets for ${event.title}` : `Ver entradas para ${event.title}`}
            accessibilityHint={english ? 'Opens the event checkout' : 'Abre el checkout del evento'}
          >
            <Text style={[styles.ticketButtonText, { color: colors.actionPrimaryContrast }]}>{english ? 'View tickets' : 'Ver entradas'}</Text>
            <Text style={[styles.ticketButtonArrow, { color: colors.actionPrimaryContrast }]}>→</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {onToggleSaved && (
        <View style={styles.actions}>
          <TouchableOpacity
            style={[
              styles.saveButton,
              { borderColor: colors.border, backgroundColor: colors.surface },
              saved && { borderColor: colors.actionPrimary, backgroundColor: colors.selected },
              saveStatus !== 'ready' && styles.saveButtonDisabled
            ]}
            onPress={onToggleSaved}
            disabled={saveStatus !== 'ready'}
            accessibilityRole="button"
            accessibilityLabel={saved
              ? savedCopy.removeNamedAccessibility(event.title)
              : `${savedCopy.saveShort} ${event.title}`}
            accessibilityState={{
              busy: saveStatus === 'loading' || saveStatus === 'updating',
              disabled: saveStatus !== 'ready',
              selected: saved,
            }}
          >
            <Text style={[styles.saveButtonText, { color: colors.textPrimary }, saved && { color: colors.actionPrimary }]}>
              {saveStatus === 'loading'
                ? savedCopy.loading
                : saveStatus === 'updating'
                  ? savedCopy.updating
                  : saveStatus === 'unavailable'
                    ? savedCopy.unavailable
                    : saved
                      ? savedCopy.saved
                      : savedCopy.saveShort}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 12,
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 }
  },
  image: {
    width: '100%',
    height: 160
  },
  imagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center'
  },
  fallbackIcon: {
    fontSize: 40
  },
  content: {
    padding: 12,
    gap: 8
  },
  title: {
    fontSize: 16,
    fontWeight: '700'
  },
  meta: {
    gap: 4
  },
  date: {
    fontSize: 13,
    fontWeight: '500'
  },
  venue: {
    fontSize: 12
  },
  artists: {
    gap: 4
  },
  artistsLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase'
  },
  artistsList: {
    fontSize: 12
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1
  },
  price: {
    fontSize: 16,
    fontWeight: '800'
  },
  priceEyebrow: {
    fontSize: 12,
    letterSpacing: 0.7,
    fontWeight: '800'
  },
  stats: {
    flexDirection: 'row',
    gap: 12
  },
  stat: {
    fontSize: 12
  },
  actions: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    alignItems: 'flex-end'
  },
  ticketActionRow: {
    paddingHorizontal: 12,
    paddingBottom: 12
  },
  ticketButton: {
    minHeight: 46,
    borderRadius: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  ticketButtonText: {
    fontSize: 14,
    fontWeight: '800'
  },
  ticketButtonArrow: {
    fontSize: 18,
    fontWeight: '700'
  },
  saveButton: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    minHeight: 44,
    minWidth: 88,
    alignItems: 'center',
    justifyContent: 'center'
  },
  saveButtonDisabled: {
    opacity: 0.6
  },
  saveButtonText: {
    fontSize: 12,
    fontWeight: '700'
  }
});

export const EventCard = memo(EventCardComponent);
