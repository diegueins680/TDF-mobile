import { useCallback, useEffect } from 'react';
import { BackHandler, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { type Href, useRouter } from 'expo-router';

import { MOBILE_LANDING_ROUTE } from '../navigation/mobileSurface';
import { useAppTheme } from '../theme/ThemeProvider';

/**
 * A way out of a screen the person cannot use. Android Back and the button both
 * return to the previous screen, or to the start screen when there is none,
 * instead of leaving the person stuck or closing the app.
 */
export function LeaveUnavailableDestination({ locale = 'es' }: { locale?: string }) {
  const router = useRouter();
  const { colors } = useAppTheme();
  const english = locale.toLowerCase().startsWith('en');

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(MOBILE_LANDING_ROUTE as Href);
  }, [router]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => subscription.remove();
  }, [leave]);

  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={leave}
      style={[styles.button, { borderColor: colors.border, backgroundColor: colors.surface }]}
    >
      <Text style={[styles.text, { color: colors.textPrimary }]}>
        {english ? 'Go back' : 'Volver'}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 48, minWidth: 180, borderRadius: 12, borderWidth: 1, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  text: { fontSize: 16, fontWeight: '800' },
});
