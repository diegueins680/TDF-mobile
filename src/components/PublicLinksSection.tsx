import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useState } from 'react';

import { openInAppPage } from '../lib/openInAppPage';
import { useUserSettings } from '../providers/UserSettingsProvider';
import { useAppTheme } from '../theme/ThemeProvider';

const PUBLIC_LINKS = [
  { es: 'Soporte', en: 'Support', url: 'https://www.tdfrecords.net/mobile-app/support.html' },
  { es: 'Política de privacidad', en: 'Privacy Policy', url: 'https://www.tdfrecords.net/mobile-app/privacy.html' },
  { es: 'Términos del servicio', en: 'Terms of Service', url: 'https://www.tdfrecords.net/mobile-app/terms.html' },
  { es: 'Eliminar mis datos', en: 'Data Deletion', url: 'https://www.tdfrecords.net/mobile-app/data-deletion.html' },
] as const;

export function PublicLinksSection() {
  const { locale } = useUserSettings();
  const { colors } = useAppTheme();
  const english = locale.toLowerCase().startsWith('en');
  const [failed, setFailed] = useState(false);

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
        {english ? 'Support and legal' : 'Soporte y legal'}
      </Text>
      <Text style={[styles.copy, { color: colors.textSecondary }]}>
        {english
          ? 'Read our support, privacy, terms and data deletion pages without leaving the app.'
          : 'Lee las páginas de soporte, privacidad, términos y eliminación de datos sin salir de la app.'}
      </Text>
      <View style={styles.list}>
        {PUBLIC_LINKS.map((link) => (
          <TouchableOpacity
            key={link.url}
            accessibilityRole="link"
            onPress={() => {
              setFailed(false);
              openInAppPage(link.url).catch(() => setFailed(true));
            }}
            style={[styles.linkCard, { borderColor: colors.border, backgroundColor: colors.surface }]}
          >
            <Text style={[styles.linkLabel, { color: colors.textPrimary }]}>{english ? link.en : link.es}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {failed ? (
        <Text accessibilityRole="alert" style={[styles.copy, { color: colors.textSecondary }]}>
          {english ? 'Could not open the page. Try again in a moment.' : 'No se pudo abrir la página. Inténtalo de nuevo en un momento.'}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  title: { fontSize: 18, fontWeight: '700' },
  copy: { lineHeight: 20 },
  list: { gap: 10 },
  linkCard: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 14, minHeight: 48, justifyContent: 'center' },
  linkLabel: { fontSize: 15, fontWeight: '700' },
});
