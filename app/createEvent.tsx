import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppTheme } from '../src/theme/ThemeProvider';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Alert, ActivityIndicator,
  FlatList, Modal, KeyboardAvoidingView, Platform
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { usePreventRemove, useNavigation } from '@react-navigation/native';

import { Events } from '../src/api/events';
import { Venues } from '../src/api/venues';
import { Artists } from '../src/api/artists';
import type { ID, ArtistProfile, Venue } from '../src/types';
import { normalizeRouteParam } from '../src/lib/routeParams';
import { useUserSettings } from '../src/providers/UserSettingsProvider';
import { describeApiError } from '../src/api/client';
import { deviceTimeZone } from '../src/lib/time';
import {
  LOCAL_DATE_ERROR,
  LOCAL_TIME_ERROR,
  formatLocalDateInput,
  formatLocalTimeInput,
  parseLocalDateTime,
} from '../src/lib/localDateTime';

type FieldErrors = Partial<Record<
  'title' | 'eventType' | 'startDate' | 'startClock' | 'endDate' | 'endClock' | 'venue' | 'artists' | 'ticketPrice',
  string
>>;

const HOUR_MS = 60 * 60 * 1000;
// A new event starts at the next full hour, in the phone's local time.
const nextFullHour = (): Date => {
  const next = new Date(Date.now() + HOUR_MS);
  next.setMinutes(0, 0, 0);
  return next;
};

const hasSameId = (left: ID | null | undefined, right: ID | null | undefined): boolean =>
  left != null && right != null && String(left) === String(right);

export default function CreateEventScreen() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { venueId: rawVenueId } = useLocalSearchParams<{ venueId?: string | string[] }>();
  const router = useRouter();
  const qc = useQueryClient();
  const {
    currency,
    catalogSource,
    catalogSyncing,
    getCatalogItems,
    getCatalogDefaults,
    refreshCatalogs,
  } = useUserSettings();
  const routeVenueId = useMemo(() => normalizeRouteParam(rawVenueId), [rawVenueId]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [eventTypeId, setEventTypeId] = useState('');
  // Date and time are typed in the phone's local time and converted to ISO only on submit.
  const [initialStart] = useState(nextFullHour);
  const [startDateInput, setStartDateInput] = useState(() => formatLocalDateInput(initialStart));
  const [startClockInput, setStartClockInput] = useState(() => formatLocalTimeInput(initialStart));
  const [endDateInput, setEndDateInput] = useState(() => formatLocalDateInput(new Date(initialStart.getTime() + 2 * HOUR_MS)));
  const [endClockInput, setEndClockInput] = useState(() => formatLocalTimeInput(new Date(initialStart.getTime() + 2 * HOUR_MS)));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [isDirty, setIsDirty] = useState(false);
  const [createdEventId, setCreatedEventId] = useState<ID | null | undefined>(undefined);
  const navigation = useNavigation();
  const localZone = useMemo(() => deviceTimeZone(), []);
  const [venueId, setVenueId] = useState<ID | null>(null);
  const [artistIds, setArtistIds] = useState<ID[]>([]);
  const [ticketPrice, setTicketPrice] = useState('');
  const [ticketUrl, setTicketUrl] = useState('');
  const [isPublic, setIsPublic] = useState(true);

  const [showVenueModal, setShowVenueModal] = useState(false);
  const [showArtistModal, setShowArtistModal] = useState(false);
  const [venueSearch, setVenueSearch] = useState('');
  const [artistSearch, setArtistSearch] = useState('');
  const [selectedVenueSnapshot, setSelectedVenueSnapshot] = useState<Venue | null>(null);
  const [selectedArtistsById, setSelectedArtistsById] = useState<Record<string, ArtistProfile>>({});

  const eventTypeOptions = useMemo(
    () => getCatalogItems('event-types').filter((item) => (
      item.active && item.workflowState === 'published' && !item.deprecatedAt
    )),
    [getCatalogItems],
  );
  const defaultEventTypeId = useMemo(
    () => getCatalogDefaults('event-types').find((entry) => (
      entry.scopeKind === 'social-event'
      && entry.scopeId === 'global'
      && !entry.localeId
      && eventTypeOptions.some((item) => item.id === entry.entityId)
    ))?.entityId ?? '',
    [eventTypeOptions, getCatalogDefaults],
  );
  const eventTypeSelectionValid = eventTypeOptions.some((item) => item.id === eventTypeId);

  const { data: venues, isLoading: venuesLoading } = useQuery({
    queryKey: ['venues', venueSearch],
    queryFn: () => venueSearch ? Venues.search(venueSearch) : Venues.list()
  });

  const { data: artists, isLoading: artistsLoading } = useQuery({
    queryKey: ['artists', artistSearch],
    queryFn: () => artistSearch ? Artists.searchByName(artistSearch) : Artists.list({ limit: 100 })
  });

  const routeVenueQuery = useQuery({
    queryKey: ['venue', routeVenueId],
    queryFn: () => (routeVenueId ? Venues.getById(routeVenueId) : null),
    enabled: Boolean(routeVenueId)
  });

  const createMutation = useMutation({
    mutationFn: (body: Parameters<typeof Events.create>[0]) => Events.create(body),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ['events'] });
      // Leaving happens in the effect below, once the unsaved-changes guard is released.
      setIsDirty(false);
      setCreatedEventId(created?.id ?? null);
    },
    onError: (err: unknown) => {
      Alert.alert('No pudimos crear el evento', describeApiError(err, 'Revisa los datos e inténtalo de nuevo.'));
    }
  });

  usePreventRemove(isDirty, ({ data }) => {
    Alert.alert(
      'Cambios sin guardar',
      '¿Quieres descartar los cambios?',
      [
        { text: 'Cancelar', style: 'cancel', onPress: () => {} },
        { text: 'Descartar', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
      ],
    );
  });

  useEffect(() => {
    if (createdEventId === undefined || isDirty) return;
    if (createdEventId === null) {
      router.back();
      return;
    }
    // Open the new event; it confirms the creation with a toast.
    router.replace({ pathname: '/eventDetail', params: { eventId: String(createdEventId), created: '1' } });
  }, [createdEventId, isDirty, router]);

  const clearError = useCallback((field: keyof FieldErrors) => {
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }, []);

  useEffect(() => {
    if (routeVenueId && !venueId) {
      setVenueId(routeVenueId);
    }
  }, [routeVenueId, venueId]);

  useEffect(() => {
    if (!eventTypeId && defaultEventTypeId) setEventTypeId(defaultEventTypeId);
  }, [defaultEventTypeId, eventTypeId]);

  useEffect(() => {
    if (!venueId || !venues?.length) return;
    const matchedVenue = venues.find((venue) => hasSameId(venue.id, venueId));
    if (matchedVenue) {
      setSelectedVenueSnapshot((current) => (
        current && hasSameId(current.id, matchedVenue.id) && current.name === matchedVenue.name
          ? current
          : matchedVenue
      ));
    }
  }, [venueId, venues]);

  useEffect(() => {
    if (!venueId || !routeVenueQuery.data || !hasSameId(routeVenueQuery.data.id, venueId)) return;
    setSelectedVenueSnapshot((current) => (
      current && hasSameId(current.id, routeVenueQuery.data.id) && current.name === routeVenueQuery.data.name
        ? current
        : routeVenueQuery.data
    ));
  }, [routeVenueQuery.data, venueId]);

  useEffect(() => {
    if (!artists?.length || artistIds.length === 0) return;
    setSelectedArtistsById((current) => {
      let changed = false;
      const next = { ...current };
      artists.forEach((artist) => {
        const artistKey = String(artist.id);
        if (!artistIds.some((id) => String(id) === artistKey)) return;
        const previous = next[artistKey];
        if (!previous || previous.name !== artist.name) {
          next[artistKey] = artist;
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [artistIds, artists]);

  const selectedVenue = useMemo(() => {
    if (selectedVenueSnapshot && hasSameId(selectedVenueSnapshot.id, venueId)) return selectedVenueSnapshot;
    if (routeVenueQuery.data && hasSameId(routeVenueQuery.data.id, venueId)) return routeVenueQuery.data;
    return null;
  }, [routeVenueQuery.data, selectedVenueSnapshot, venueId]);

  const artistById = useMemo(() => {
    const map = new Map<string, ArtistProfile>();
    Object.keys(selectedArtistsById).forEach((key) => {
      map.set(key, selectedArtistsById[key]);
    });
    (artists ?? []).forEach((artist) => map.set(String(artist.id), artist));
    return map;
  }, [artists, selectedArtistsById]);
  const selectedArtistNames = useMemo(
    () => artistIds.map((id) => artistById.get(String(id))?.name).filter((name): name is string => Boolean(name)),
    [artistById, artistIds]
  );

  const endProvided = endDateInput.trim() !== '' || endClockInput.trim() !== '';

  // Inline check when leaving a field: reports the problem, never rewrites the text.
  const validateStartFields = useCallback(() => {
    const parsed = parseLocalDateTime(startDateInput, startClockInput);
    setErrors((current) => ({
      ...current,
      startDate: !parsed.ok && parsed.dateInvalid ? LOCAL_DATE_ERROR : undefined,
      startClock: !parsed.ok && parsed.timeInvalid ? LOCAL_TIME_ERROR : undefined,
    }));
  }, [startClockInput, startDateInput]);

  const validateEndFields = useCallback(() => {
    if (!endProvided) {
      setErrors((current) => ({ ...current, endDate: undefined, endClock: undefined }));
      return;
    }
    const parsed = parseLocalDateTime(endDateInput, endClockInput);
    setErrors((current) => ({
      ...current,
      endDate: !parsed.ok && parsed.dateInvalid ? LOCAL_DATE_ERROR : undefined,
      endClock: !parsed.ok && parsed.timeInvalid ? LOCAL_TIME_ERROR : undefined,
    }));
  }, [endClockInput, endDateInput, endProvided]);

  const applyStart = useCallback((date: Date) => {
    setStartDateInput(formatLocalDateInput(date));
    setStartClockInput(formatLocalTimeInput(date));
    setErrors((current) => ({ ...current, startDate: undefined, startClock: undefined }));
    setIsDirty(true);
  }, []);

  const applyEnd = useCallback((date: Date | null) => {
    setEndDateInput(date ? formatLocalDateInput(date) : '');
    setEndClockInput(date ? formatLocalTimeInput(date) : '');
    setErrors((current) => ({ ...current, endDate: undefined, endClock: undefined }));
    setIsDirty(true);
  }, []);

  const toggleArtist = useCallback((artistId: ID) => {
    const artistKey = String(artistId);
    const selectedArtist = (artists ?? []).find((artist) => hasSameId(artist.id, artistId));

    setIsDirty(true);
    clearError('artists');
    setArtistIds((current) => (
      current.some((id) => String(id) === artistKey)
        ? current.filter((id) => String(id) !== artistKey)
        : [...current, artistId]
    ));
    setSelectedArtistsById((current) => {
      const next = { ...current };
      if (next[artistKey]) {
        delete next[artistKey];
        return next;
      }
      if (selectedArtist) {
        next[artistKey] = selectedArtist;
      }
      return next;
    });
  }, [artists, clearError]);

  const handleCreateVenue = useCallback(() => {
    setShowVenueModal(false);
    router.push('/createVenue');
  }, [router]);

  const handleCreateArtist = useCallback(() => {
    setShowArtistModal(false);
    router.push('/createArtistProfile');
  }, [router]);

  const handleCreateEvent = useCallback(() => {
    const nextErrors: FieldErrors = {};
    const parsedStart = parseLocalDateTime(startDateInput, startClockInput);
    if (!parsedStart.ok) {
      if (parsedStart.dateInvalid) nextErrors.startDate = LOCAL_DATE_ERROR;
      if (parsedStart.timeInvalid) nextErrors.startClock = LOCAL_TIME_ERROR;
    }
    const parsedEnd = endProvided ? parseLocalDateTime(endDateInput, endClockInput) : null;
    if (parsedEnd && !parsedEnd.ok) {
      if (parsedEnd.dateInvalid) nextErrors.endDate = LOCAL_DATE_ERROR;
      if (parsedEnd.timeInvalid) nextErrors.endClock = LOCAL_TIME_ERROR;
    }
    if (parsedStart.date && parsedEnd?.date && parsedStart.date >= parsedEnd.date) {
      nextErrors.endClock = 'El fin debe ser posterior al inicio.';
    }

    if (!title.trim()) nextErrors.title = 'Escribe el nombre del evento.';
    if (!eventTypeSelectionValid) {
      nextErrors.eventType = catalogSource === 'emergency'
        ? 'Conéctate y sincroniza los catálogos antes de crear el evento.'
        : 'El tipo seleccionado ya no está disponible. Sincroniza y elige otro tipo.';
    }
    if (!venueId) nextErrors.venue = 'Selecciona un lugar.';
    if (artistIds.length === 0) nextErrors.artists = 'Selecciona al menos un artista.';

    const trimmedPrice = ticketPrice.trim().replace(',', '.');
    const parsedPrice = trimmedPrice ? Number(trimmedPrice) : undefined;
    if (trimmedPrice && !Number.isFinite(parsedPrice)) {
      nextErrors.ticketPrice = 'El precio de entrada debe ser un número.';
    } else if (typeof parsedPrice === 'number' && parsedPrice < 0) {
      nextErrors.ticketPrice = 'El precio de entrada debe ser cero o mayor.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !parsedStart.ok || !parsedStart.date || !venueId || (parsedEnd && !parsedEnd.ok)) return;

    createMutation.mutate({
      eventTypeId,
      title: title.trim(),
      description: description.trim(),
      startTime: parsedStart.date.toISOString(),
      endTime: parsedEnd?.date?.toISOString() ?? null,
      venueId,
      artistIds,
      ticketPrice: parsedPrice,
      currency,
      ticketUrl: ticketUrl.trim() || undefined,
      isPublic
    });
  }, [title, description, eventTypeId, eventTypeSelectionValid, venueId, artistIds, startDateInput, startClockInput, endDateInput, endClockInput, endProvided, ticketPrice, ticketUrl, isPublic, currency, catalogSource, createMutation]);

  const renderVenueItem = useCallback(({ item }: { item: Venue }) => (
    <TouchableOpacity
      style={styles.modalItem}
      accessibilityRole="button"
      accessibilityLabel={`Seleccionar ${item.name}`}
      onPress={() => {
        setVenueId(item.id);
        setSelectedVenueSnapshot(item);
        setShowVenueModal(false);
        setIsDirty(true);
        clearError('venue');
      }}
    >
      <Text style={styles.modalItemTitle}>{item.name}</Text>
      <Text style={styles.modalItemSubtitle}>{item.city}</Text>
    </TouchableOpacity>
  ), [clearError, styles]);

  const renderArtistItem = useCallback(({ item }: { item: ArtistProfile }) => (
    <TouchableOpacity
      style={[styles.modalItem, artistIds.some((id) => hasSameId(id, item.id)) && styles.modalItemSelected]}
      onPress={() => toggleArtist(item.id)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: artistIds.some((id) => hasSameId(id, item.id)) }}
      accessibilityLabel={item.name}
    >
      <Text style={styles.modalItemTitle}>{item.name}</Text>
      {item.genres && <Text style={styles.modalItemSubtitle}>{item.genres.join(', ')}</Text>}
    </TouchableOpacity>
  ), [artistIds, styles, toggleArtist]);

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.screenHeader}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Volver"
            hitSlop={8}
          >
            <Text style={styles.backButtonText}>← Volver</Text>
          </TouchableOpacity>
          <Text style={styles.screenTitle} accessibilityRole="header">Nuevo evento</Text>
        </View>

        <Text style={styles.sectionTitle}>Datos del evento</Text>

        <View style={styles.field}>
          <Text style={styles.label}>Nombre *</Text>
          <TextInput
            placeholder="Nombre del evento"
            accessibilityLabel="Nombre del evento"
            value={title}
            onChangeText={(text) => { setTitle(text); setIsDirty(true); clearError('title'); }}
            style={[styles.input, errors.title ? styles.inputError : null]}
            placeholderTextColor={colors.textSecondary}
          />
          {errors.title ? <Text style={styles.fieldError} accessibilityRole="alert">{errors.title}</Text> : null}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Descripción</Text>
          <TextInput
            placeholder="¿De qué trata este evento?"
            accessibilityLabel="Descripción del evento"
            value={description}
            onChangeText={(text) => { setDescription(text); setIsDirty(true); }}
            style={[styles.input, styles.inputMultiline]}
            multiline
            numberOfLines={3}
            placeholderTextColor={colors.textSecondary}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Tipo de evento *</Text>
          {eventTypeOptions.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.catalogOptions}
              accessibilityRole="radiogroup"
            >
              {eventTypeOptions.map((item) => {
                const selected = item.id === eventTypeId;
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.catalogOption, selected && styles.catalogOptionSelected]}
                    onPress={() => { setEventTypeId(item.id); setIsDirty(true); clearError('eventType'); }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={`Tipo de evento: ${item.name}`}
                  >
                    <Text style={[styles.catalogOptionText, selected && styles.catalogOptionTextSelected]}>
                      {item.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.catalogUnavailable} accessibilityRole="alert">
              <Text style={styles.catalogUnavailableText}>
                {catalogSyncing
                  ? 'Sincronizando tipos de evento…'
                  : 'No hay tipos de evento publicados disponibles. Tu borrador se conservará.'}
              </Text>
              {!catalogSyncing && (
                <TouchableOpacity
                  style={styles.refreshCatalogButton}
                  onPress={() => { void refreshCatalogs(); }}
                  accessibilityRole="button"
                  accessibilityLabel="Volver a sincronizar tipos de evento"
                >
                  <Text style={styles.refreshCatalogButtonText}>Sincronizar</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
          {eventTypeId !== '' && !eventTypeSelectionValid && eventTypeOptions.length > 0 && (
            <Text style={styles.catalogConflict} accessibilityRole="alert">
              El tipo elegido dejó de estar disponible. Selecciona uno vigente para continuar.
            </Text>
          )}
          {errors.eventType ? <Text style={styles.fieldError} accessibilityRole="alert">{errors.eventType}</Text> : null}
        </View>

        <Text style={styles.sectionTitle}>Fecha y hora</Text>
        <Text style={styles.helper}>Usa la hora local de este teléfono ({localZone}).</Text>

        <View style={styles.field}>
          <Text style={styles.label}>Inicio *</Text>
          <View style={styles.dateTimeRow}>
            <View style={styles.dateColumn}>
              <TextInput
                placeholder="DD/MM/AAAA"
                accessibilityLabel="Fecha de inicio, día, mes y año"
                value={startDateInput}
                onChangeText={(text) => { setStartDateInput(text); setIsDirty(true); clearError('startDate'); }}
                onBlur={validateStartFields}
                style={[styles.input, errors.startDate ? styles.inputError : null]}
                placeholderTextColor={colors.textSecondary}
                keyboardType="numbers-and-punctuation"
                autoCorrect={false}
                maxLength={12}
              />
            </View>
            <View style={styles.timeColumn}>
              <TextInput
                placeholder="HH:mm"
                accessibilityLabel="Hora de inicio, formato de 24 horas"
                value={startClockInput}
                onChangeText={(text) => { setStartClockInput(text); setIsDirty(true); clearError('startClock'); }}
                onBlur={validateStartFields}
                style={[styles.input, errors.startClock ? styles.inputError : null]}
                placeholderTextColor={colors.textSecondary}
                keyboardType="numbers-and-punctuation"
                autoCorrect={false}
                maxLength={5}
              />
            </View>
          </View>
          {errors.startDate ? <Text style={styles.fieldError} accessibilityRole="alert">{errors.startDate}</Text> : null}
          {errors.startClock ? <Text style={styles.fieldError} accessibilityRole="alert">{errors.startClock}</Text> : null}
          <View style={styles.row}>
            <TouchableOpacity style={styles.smallButton} accessibilityRole="button" onPress={() => applyStart(new Date())}>
              <Text style={styles.smallButtonText}>Ahora</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.smallButton} accessibilityRole="button" onPress={() => applyStart(new Date(Date.now() + HOUR_MS))}>
              <Text style={styles.smallButtonText}>En 1 hora</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Fin (opcional)</Text>
          <View style={styles.dateTimeRow}>
            <View style={styles.dateColumn}>
              <TextInput
                placeholder="DD/MM/AAAA"
                accessibilityLabel="Fecha de fin, día, mes y año"
                value={endDateInput}
                onChangeText={(text) => { setEndDateInput(text); setIsDirty(true); clearError('endDate'); }}
                onBlur={validateEndFields}
                style={[styles.input, errors.endDate ? styles.inputError : null]}
                placeholderTextColor={colors.textSecondary}
                keyboardType="numbers-and-punctuation"
                autoCorrect={false}
                maxLength={12}
              />
            </View>
            <View style={styles.timeColumn}>
              <TextInput
                placeholder="HH:mm"
                accessibilityLabel="Hora de fin, formato de 24 horas"
                value={endClockInput}
                onChangeText={(text) => { setEndClockInput(text); setIsDirty(true); clearError('endClock'); }}
                onBlur={validateEndFields}
                style={[styles.input, errors.endClock ? styles.inputError : null]}
                placeholderTextColor={colors.textSecondary}
                keyboardType="numbers-and-punctuation"
                autoCorrect={false}
                maxLength={5}
              />
            </View>
          </View>
          {errors.endDate ? <Text style={styles.fieldError} accessibilityRole="alert">{errors.endDate}</Text> : null}
          {errors.endClock ? <Text style={styles.fieldError} accessibilityRole="alert">{errors.endClock}</Text> : null}
          {!endProvided ? <Text style={styles.helper}>Sin hora de fin: el evento mostrará “Fin por confirmar”.</Text> : null}
          <View style={styles.row}>
            <TouchableOpacity
              style={styles.smallButton}
              accessibilityRole="button"
              onPress={() => {
                const start = parseLocalDateTime(startDateInput, startClockInput);
                applyEnd(new Date((start.date ? start.date.getTime() : Date.now()) + 2 * HOUR_MS));
              }}
            >
              <Text style={styles.smallButtonText}>2 h después del inicio</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.smallButton} accessibilityRole="button" onPress={() => applyEnd(null)}>
              <Text style={styles.smallButtonText}>Fin por confirmar</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Lugar y artistas</Text>

        <TouchableOpacity style={styles.field} onPress={() => setShowVenueModal(true)} accessibilityRole="button">
          <Text style={styles.label}>Lugar *</Text>
          <View style={[styles.selectedBox, errors.venue ? styles.inputError : null]}>
            <Text style={selectedVenue ? styles.selectedText : styles.placeholder}>
              {selectedVenue?.name || (routeVenueQuery.isLoading && venueId ? 'Cargando lugar…' : 'Selecciona un lugar')}
            </Text>
          </View>
          {errors.venue ? <Text style={styles.fieldError} accessibilityRole="alert">{errors.venue}</Text> : null}
        </TouchableOpacity>

        <TouchableOpacity style={styles.field} onPress={() => setShowArtistModal(true)} accessibilityRole="button">
          <Text style={styles.label}>Artistas *</Text>
          {artistIds.length > 0 ? (
            <View style={styles.selectedBox}>
              <Text style={styles.selectedText}>
                {artistIds.length} artista{artistIds.length !== 1 ? 's' : ''} seleccionado{artistIds.length !== 1 ? 's' : ''}
              </Text>
              {selectedArtistNames.length > 0 && (
                <Text style={styles.selectedSubtext}>
                  {selectedArtistNames.slice(0, 3).join(', ')}
                  {selectedArtistNames.length > 3 ? ` +${selectedArtistNames.length - 3}` : ''}
                </Text>
              )}
            </View>
          ) : (
            <View style={[styles.selectedBox, errors.artists ? styles.inputError : null]}>
              <Text style={styles.placeholder}>Selecciona artistas</Text>
            </View>
          )}
          {errors.artists ? <Text style={styles.fieldError} accessibilityRole="alert">{errors.artists}</Text> : null}
        </TouchableOpacity>

        <Text style={styles.sectionTitle}>Entradas</Text>

        <View style={styles.field}>
          <Text style={styles.label}>Precio ({currency})</Text>
          <TextInput
            placeholder="0.00"
            value={ticketPrice}
            onChangeText={(text) => { setTicketPrice(text); setIsDirty(true); clearError('ticketPrice'); }}
            style={[styles.input, errors.ticketPrice ? styles.inputError : null]}
            keyboardType="decimal-pad"
            accessibilityLabel={`Precio de entrada en ${currency}`}
            placeholderTextColor={colors.textSecondary}
          />
          {errors.ticketPrice ? <Text style={styles.fieldError} accessibilityRole="alert">{errors.ticketPrice}</Text> : null}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>URL de entradas</Text>
          <TextInput
            placeholder="https://..."
            accessibilityLabel="URL de entradas"
            value={ticketUrl}
            onChangeText={(text) => { setTicketUrl(text); setIsDirty(true); }}
            style={styles.input}
            placeholderTextColor={colors.textSecondary}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <View style={styles.field}>
          <TouchableOpacity
            style={styles.checkbox}
            onPress={() => { setIsPublic(!isPublic); setIsDirty(true); }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isPublic }}
            accessibilityLabel="Hacer evento público"
          >
            <View style={[styles.checkboxBox, isPublic && styles.checkboxBoxChecked]} />
            <Text style={styles.checkboxLabel}>Hacer evento público</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={[styles.createButton, (!eventTypeSelectionValid || createMutation.isPending) && styles.createButtonDisabled]}
          onPress={handleCreateEvent}
          disabled={!eventTypeSelectionValid || createMutation.isPending}
          accessibilityRole="button"
          accessibilityState={{ disabled: !eventTypeSelectionValid || createMutation.isPending }}
        >
          {createMutation.isPending ? (
            <ActivityIndicator color={colors.actionPrimaryContrast} />
          ) : (
            <Text style={styles.createButtonText}>Crear evento</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
      </KeyboardAvoidingView>

      {/* Venue Modal */}
      <Modal
        visible={showVenueModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowVenueModal(false)}
        accessibilityViewIsModal
      >
        <SafeAreaView style={styles.modal}>
          <View style={styles.modalHeader}>
            <TouchableOpacity
              style={styles.modalHeaderAction}
              onPress={() => setShowVenueModal(false)}
              accessibilityRole="button"
              accessibilityLabel="Cerrar selector de lugar"
            >
              <Text style={styles.modalClose}>Cancelar</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Seleccionar lugar</Text>
            <TouchableOpacity
              style={styles.modalHeaderAction}
              onPress={handleCreateVenue}
              accessibilityRole="button"
              accessibilityLabel="Crear un lugar nuevo"
            >
              <Text style={styles.modalCreate}>+ Nuevo</Text>
            </TouchableOpacity>
          </View>

          <TextInput
            placeholder="Buscar lugares…"
            accessibilityLabel="Buscar lugares"
            value={venueSearch}
            onChangeText={setVenueSearch}
            style={styles.modalSearchInput}
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
          />

          {venuesLoading ? (
            <View style={styles.modalLoading}>
              <ActivityIndicator size="large" color={colors.actionPrimary} />
            </View>
          ) : (
            <FlatList
              data={venues}
              renderItem={renderVenueItem}
              keyExtractor={item => String(item.id)}
              contentContainerStyle={styles.modalList}
            />
          )}
        </SafeAreaView>
      </Modal>

      {/* Artist Modal */}
      <Modal
        visible={showArtistModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowArtistModal(false)}
        accessibilityViewIsModal
      >
        <SafeAreaView style={styles.modal}>
          <View style={styles.modalHeader}>
            <TouchableOpacity
              style={styles.modalHeaderAction}
              onPress={() => setShowArtistModal(false)}
              accessibilityRole="button"
              accessibilityLabel="Cerrar selector de artistas"
            >
              <Text style={styles.modalClose}>Listo</Text>
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Seleccionar artistas</Text>
            <TouchableOpacity
              style={styles.modalHeaderAction}
              onPress={handleCreateArtist}
              accessibilityRole="button"
              accessibilityLabel="Crear un artista nuevo"
            >
              <Text style={styles.modalCreate}>+ Nuevo</Text>
            </TouchableOpacity>
          </View>

          <TextInput
            placeholder="Buscar artistas…"
            accessibilityLabel="Buscar artistas"
            value={artistSearch}
            onChangeText={setArtistSearch}
            style={styles.modalSearchInput}
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
          />

          {artistsLoading ? (
            <View style={styles.modalLoading}>
              <ActivityIndicator size="large" color={colors.actionPrimary} />
            </View>
          ) : (
            <FlatList
              data={artists}
              renderItem={renderArtistItem}
              keyExtractor={item => String(item.id)}
              contentContainerStyle={styles.modalList}
            />
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

type ScreenColors = ReturnType<typeof useAppTheme>['colors'];

const createStyles = (c: ScreenColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.canvas },
  flex: { flex: 1 },
  screenHeader: { gap: 4 },
  backButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingRight: 12 },
  backButtonText: { color: c.actionPrimary, fontSize: 15, fontWeight: '600' },
  screenTitle: { fontSize: 22, fontWeight: '800', color: c.textPrimary },
  helper: { fontSize: 12, lineHeight: 17, color: c.textSecondary, marginBottom: 8 },
  dateTimeRow: { flexDirection: 'row', gap: 8 },
  dateColumn: { flex: 3 },
  timeColumn: { flex: 2 },
  inputError: { borderColor: c.danger },
  fieldError: { color: c.danger, fontSize: 13, lineHeight: 18, marginTop: 6 },
  content: { paddingHorizontal: 16, paddingVertical: 12, paddingBottom: 24 },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: c.textPrimary, marginTop: 16, marginBottom: 12, textTransform: 'uppercase' },
  field: { marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  label: { fontSize: 12, fontWeight: '600', color: c.textSecondary, marginBottom: 6 },
  input: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: c.textPrimary },
  inputMultiline: { height: 80, textAlignVertical: 'top', paddingVertical: 10 },
  selectedBox: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, justifyContent: 'center' },
  selectedText: { fontSize: 14, color: c.textPrimary, fontWeight: '500' },
  selectedSubtext: { fontSize: 12, color: c.textSecondary, marginTop: 2 },
  placeholder: { fontSize: 14, color: c.textSecondary },
  catalogOptions: { gap: 8, paddingVertical: 2 },
  catalogOption: { minHeight: 44, justifyContent: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 22, paddingHorizontal: 16 },
  catalogOptionSelected: { backgroundColor: c.selected, borderColor: c.actionPrimary },
  catalogOptionText: { color: c.textPrimary, fontSize: 14, fontWeight: '600' },
  catalogOptionTextSelected: { color: c.actionPrimary },
  catalogUnavailable: { backgroundColor: c.warningSurface, borderWidth: 1, borderColor: c.warningBorder, borderRadius: 8, padding: 12 },
  catalogUnavailableText: { color: c.textPrimary, fontSize: 13, lineHeight: 18 },
  catalogConflict: { color: c.danger, fontSize: 13, lineHeight: 18, marginTop: 8 },
  refreshCatalogButton: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 8, paddingHorizontal: 14, borderRadius: 8, backgroundColor: c.warningBorder },
  refreshCatalogButtonText: { color: c.actionPrimaryContrast, fontSize: 14, fontWeight: '700' },
  checkbox: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkboxBox: { width: 20, height: 20, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 4, backgroundColor: c.surface },
  checkboxBoxChecked: { backgroundColor: c.actionPrimary, borderColor: c.actionPrimary },
  checkboxLabel: { fontSize: 14, color: c.textPrimary },
  createButton: { backgroundColor: c.actionPrimary, paddingVertical: 12, borderRadius: 8, alignItems: 'center', marginTop: 16 },
  createButtonDisabled: { opacity: 0.5 },
  createButtonText: { color: c.actionPrimaryContrast, fontSize: 14, fontWeight: '700' },
  modal: { flex: 1, backgroundColor: c.surface },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  modalHeaderAction: { minWidth: 60, minHeight: 44, justifyContent: 'center' },
  modalClose: { fontSize: 14, color: c.actionPrimary, fontWeight: '600' },
  modalCreate: { fontSize: 14, color: c.success, fontWeight: '600' },
  modalTitle: { fontSize: 16, fontWeight: '700', color: c.textPrimary },
  modalSearchInput: { marginHorizontal: 16, marginVertical: 12, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, color: c.textPrimary },
  modalList: { paddingHorizontal: 16, paddingBottom: 24 },
  modalItem: { backgroundColor: c.surface, padding: 12, borderRadius: 8, marginBottom: 8, borderWidth: 1, borderColor: c.borderSubtle },
  modalItemSelected: { backgroundColor: c.selected, borderColor: c.actionPrimary },
  modalItemTitle: { fontSize: 14, fontWeight: '600', color: c.textPrimary },
  modalItemSubtitle: { fontSize: 12, color: c.textSecondary, marginTop: 4 },
  modalLoading: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  smallButton: { backgroundColor: c.surfaceMuted, minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8 },
  smallButtonText: { color: c.textPrimary, fontWeight: '700' }
});
