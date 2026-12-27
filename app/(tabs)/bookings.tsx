import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { Alert, View, Text, FlatList, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { createBooking, listBookings } from '../../src/api/bookings';
import { loadServiceOfferingSnapshot } from '../../src/lib/serviceCatalogSnapshot';
import { ExperienceReviews } from '../../src/components/reviews/ExperienceReviews';
import type { Booking } from '../../src/types';
import { useAppTheme } from '../../src/theme/ThemeProvider';

export default function Bookings() {
  const { colors } = useAppTheme();
  const qc = useQueryClient();
  const q = useQuery<Booking[]>({ queryKey: ['bookings'], queryFn: listBookings });
  const servicesQuery = useQuery({
    queryKey: ['service-offerings', 'snapshot'],
    queryFn: () => loadServiceOfferingSnapshot('es'),
  });
  const defaultService = servicesQuery.data?.[0] ?? null;

  const m = useMutation({
    mutationFn: createBooking,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['bookings'] })
  });

  const items = useMemo(() => q.data ?? [], [q.data]);
  const sorted = useMemo(() => [...items].sort((a, b) => a.start.localeCompare(b.start)), [items]);

  const createQuickSession = useCallback(() => {
    if (!defaultService) return;
    const durationMinutes = defaultService.scDefaultDurationMinutes ?? 60;
    // One tap used to create a real booking starting immediately; name what
    // will be created and let the person back out.
    Alert.alert(
      `¿Reservar ${defaultService.scName} ahora?`,
      `Se creará una reserva que empieza en este momento y dura ${durationMinutes} minutos.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Reservar ahora',
          onPress: () => {
            const now = new Date();
            m.mutate({
              title: defaultService.scName,
              start: now.toISOString(),
              end: new Date(now.getTime() + durationMinutes * 60 * 1000).toISOString(),
              serviceOfferingId: defaultService.scId,
            });
          },
        },
      ],
    );
  }, [defaultService, m]);

  const renderItem = useCallback(({ item }: { item: Booking }) => (
    <View style={{ backgroundColor: colors.surface, borderRadius: 8, padding: 12, borderWidth: 1, borderColor: colors.borderSubtle }}>
      <Text style={{ fontWeight: '700', color: colors.textPrimary }}>{item.title}</Text>
      <Text style={{ color: colors.textSecondary }}>{item.start}</Text>
      <Text style={{ color: colors.textSecondary }}>{item.end}</Text>
      {item.status ? <Text style={{ color: colors.success, marginTop: 4 }}>{item.status}</Text> : null}
    </View>
  ), [colors]);

  const keyExtractor = useCallback((item: Booking, index: number) => (
    `${item.id}-${item.start}-${index}`
  ), []);

  const renderEmpty = useCallback(() => (
    <View style={{ padding: 20 }}>
      <Text style={{ color: colors.textSecondary }}>No tienes reservas.</Text>
    </View>
  ), [colors]);

  const Separator = useCallback(() => <View style={{ height: 8 }} />, []);

  if (q.isError) {
    const message = q.error instanceof Error ? q.error.message : 'No se pudieron cargar las reservas.';
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, padding: 20, backgroundColor: colors.canvas }}>
        <Text style={{ color: colors.danger }}>{message}</Text>
      </SafeAreaView>
    );
  }

  if (q.isLoading) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, padding: 20, backgroundColor: colors.canvas }}>
        <Text style={{ color: colors.textSecondary }}>Cargando reservas…</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, padding: 16, backgroundColor: colors.canvas }}>
      <TouchableOpacity
        onPress={createQuickSession}
        disabled={!defaultService || m.isPending}
        accessibilityRole="button"
        accessibilityLabel={defaultService ? `Crear sesión rápida de ${defaultService.scName}` : 'Catálogo de servicios no disponible'}
        style={{ backgroundColor: colors.actionPrimary, opacity: defaultService ? 1 : 0.5, padding: 12, borderRadius: 8, marginBottom: 12, minHeight: 44, justifyContent: 'center' }}
      >
        <Text style={{ color: colors.actionPrimaryContrast, fontWeight: '700', textAlign: 'center' }}>
          {defaultService ? `Crear sesión rápida · ${defaultService.scName}` : 'Catálogo de servicios no disponible'}
        </Text>
      </TouchableOpacity>

      <FlatList
        data={sorted}
        keyExtractor={keyExtractor}
        ItemSeparatorComponent={Separator}
        renderItem={renderItem}
        ListHeaderComponent={defaultService ? (
          <View style={{ marginBottom: 16 }}>
            <ExperienceReviews
              targetKind="service_offering"
              targetId={defaultService.scId}
              title={`Reseñas de ${defaultService.scName}`}
            />
          </View>
        ) : null}
        ListEmptyComponent={renderEmpty}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        windowSize={8}
        removeClippedSubviews
      />
    </SafeAreaView>
  );
}
