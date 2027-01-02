import { useEffect, useRef } from 'react';
import { ActivityIndicator, Linking, ScrollView, Text, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getAnalyticsClient } from '../src/analytics/posthog';
import { get } from '../src/api/client';
import { getNotification, markNotificationRead } from '../src/api/notifications';
import { notificationTargetPath, positiveNotificationId } from '../src/navigation/notificationTarget';
import { useAuth } from '../src/providers/AuthProvider';
import { useAppTheme } from '../src/theme/ThemeProvider';
import { useUserSettings } from '../src/providers/UserSettingsProvider';
import { AccessRequestDetail } from '../src/notifications/AccessRequestDetail';
import { PushPermissionPrompt } from '../src/notifications/PushPermissionPrompt';

function FollowerProfile({ id }: { id: number }) {
  const { partyId } = useAuth();
  const { colors } = useAppTheme();
  const { locale } = useUserSettings();
  const query = useQuery({ queryKey: ['notification-profile', partyId, id],
    queryFn: () => get<{ sppPartyId: number; sppDisplayName: string; sppBio?: string; sppCity?: string }>(`/social/profiles/${id}`), retry: false });
  if (query.isPending) return <ActivityIndicator />;
  if (query.isError || !query.data) return <Text accessibilityRole="alert" style={{ color: colors.textPrimary }}>{locale.startsWith('en') ? 'This profile is unavailable to your account.' : 'Este perfil no está disponible para tu cuenta.'}</Text>;
  return <><Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 26 }}>{query.data.sppDisplayName}</Text>
    <Text style={{ color: colors.textPrimary }}>{query.data.sppBio}</Text><Text style={{ color: colors.textSecondary }}>{query.data.sppCity}</Text></>;
}

export default function NotificationScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ notificationId?: string }>();
  const id = typeof params.notificationId === 'string' && /^\d+$/.test(params.notificationId)
    ? positiveNotificationId(Number(params.notificationId)) : null;
  const { partyId } = useAuth();
  const { colors } = useAppTheme();
  const { locale } = useUserSettings();
  const english = locale.startsWith('en');
  const client = useQueryClient();
  const readAttempt = useRef('');
  const query = useQuery({ queryKey: ['notifications', partyId, id], queryFn: () => getNotification(Number(id)), enabled: Boolean(id), retry: false });
  const read = useMutation({ mutationFn: markNotificationRead,
    onSuccess: () => { void client.invalidateQueries({ queryKey: ['notifications'] }); void client.invalidateQueries({ queryKey: ['notification-count'] }); } });
  const notification = query.isError ? undefined : query.data;
  const markRead = read.mutate;
  useEffect(() => {
    const key = `${partyId}:${id}`;
    if (notification && !notification.nIsRead && readAttempt.current !== key) {
      readAttempt.current = key;
      markRead(notification.nId);
    }
  }, [notification, markRead, partyId, id]);
  const targetId = notification && positiveNotificationId(notification.nTargetId);
  const path = notification && notificationTargetPath(notification);
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}><ScrollView contentContainerStyle={{ padding: 24, gap: 16, backgroundColor: colors.canvas, flexGrow: 1 }}>
    <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 22 }}>{notification?.nTitle ?? (english ? 'Notification' : 'Notificación')}</Text>
    <PushPermissionPrompt locale={locale} />
    {query.isPending && id && <ActivityIndicator />}
    {read.isError && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{english ? 'Could not mark as read. Reopen to retry.' : 'No se pudo marcar como leída. Vuelve a abrirla para reintentar.'}</Text>}
    {notification?.nTargetType === 'party_profile' && targetId ? <FollowerProfile id={Number(targetId)} />
      : notification?.nTargetType === 'feature_access_request' && targetId ? <AccessRequestDetail id={Number(targetId)} />
      : <><Text style={{ color: colors.textPrimary }}>{notification?.nBody}</Text>
        <Text style={{ color: colors.textSecondary }}>{notification?.nTargetType === 'social_follow_request' ? (english ? 'Answer it from your community tab.' : 'Respóndela desde tu pestaña de comunidad.') : path?.startsWith('/conversacion/') ? (english ? 'Open the exact conversation below.' : 'Abre la conversación exacta a continuación.') : path
          ? (english ? 'Continue to this resource on TDF web. Sign in there if needed.' : 'Continúa a este recurso en TDF web. Inicia sesión allí si es necesario.')
          : (english ? 'The specific destination is unavailable or its original reference was not retained.' : 'El destino específico no está disponible o no se conservó su referencia original.')}</Text></>}
    {notification?.nTargetType === 'social_follow_request' && <Link href="/(tabs)/social" style={{ color: colors.actionPrimary, minHeight: 44 }}>{english ? 'Review requests to follow you' : 'Ver solicitudes para seguirte'}</Link>}
    {path && notification?.nTargetType !== 'social_follow_request' && <TouchableOpacity accessibilityRole="link" style={{ minHeight: 44, padding: 12 }} onPress={() => { getAnalyticsClient().capture('notification_opened', { platform: 'mobile', notification_type: notification?.nType }); if (path.startsWith('/conversacion/')) router.push(path as never); else void Linking.openURL(`https://www.tdfrecords.net${path}`); }}><Text style={{ color: colors.actionPrimary }}>{path.startsWith('/conversacion/') ? (english ? 'Open discussion' : 'Abrir conversación') : (english ? 'Open on TDF web' : 'Abrir en TDF web')}</Text></TouchableOpacity>}
    <Link href="/" style={{ color: colors.actionPrimary, minHeight: 44 }}>{english ? 'Home' : 'Inicio'}</Link>
    <Link href="/access-requests" style={{ color: colors.actionPrimary, minHeight: 44 }}>{english ? 'My access requests' : 'Mis solicitudes de acceso'}</Link>
  </ScrollView></SafeAreaView>;
}
