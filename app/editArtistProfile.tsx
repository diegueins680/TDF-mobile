import React, { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { useAppTheme } from '../src/theme/ThemeProvider';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Alert, ActivityIndicator,
  SafeAreaView, KeyboardAvoidingView, Platform
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { usePreventRemove, useNavigation } from '@react-navigation/native';

import { Artists } from '../src/api/artists';
import { normalizeRouteParam } from '../src/lib/routeParams';
import { useAnalytics } from '../src/analytics/AnalyticsProvider';
import { useUserSettings } from '../src/providers/UserSettingsProvider';
import { t } from '../src/i18n';
import { resolveTaxonomyLanguage } from '../src/features/taxonomyFilters/taxonomyFilterModel';
import {
  GenreSuggestionModal,
  MyGenreSuggestions,
  type ReadyGenre,
} from '../src/features/taxonomyFilters/GenreSuggestionModal';

export default function EditArtistProfileScreen() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { artistId: rawArtistId } = useLocalSearchParams<{ artistId?: string | string[] }>();
  const router = useRouter();
  const qc = useQueryClient();
  const analytics = useAnalytics();
  const artistId = normalizeRouteParam(rawArtistId);
  const { getCatalogItems, catalogSyncing, locale } = useUserSettings();
  const catalogGenres = getCatalogItems('genres');
  const language = resolveTaxonomyLanguage(locale);

  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [selectedGenreIds, setSelectedGenreIds] = useState<string[]>([]);
  const [instagramHandle, setInstagramHandle] = useState('');
  const [spotifyUrl, setSpotifyUrl] = useState('');
  const [showGenreSelect, setShowGenreSelect] = useState(false);
  const [showGenreSuggestion, setShowGenreSuggestion] = useState(false);
  // TAX-GENRE-SUGGESTION-001: genres added through a suggestion (new, or an
  // existing match) may not be in the synced catalog yet.
  const [readyGenres, setReadyGenres] = useState<ReadyGenre[]>([]);

  const genreOptions = React.useMemo(() => {
    const catalogIds = new Set(catalogGenres.map((genre) => genre.id));
    return [...catalogGenres, ...readyGenres.filter((genre) => !catalogIds.has(genre.id))];
  }, [catalogGenres, readyGenres]);

  const nameRef = useRef<TextInput>(null);
  const bioRef = useRef<TextInput>(null);
  const imageUrlRef = useRef<TextInput>(null);
  const instagramRef = useRef<TextInput>(null);
  const spotifyRef = useRef<TextInput>(null);

  const navigation = useNavigation();
  const [isDirty, setIsDirty] = useState(false);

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

  const artistQuery = useQuery({
    queryKey: ['artist', artistId],
    queryFn: () => (artistId ? Artists.getById(artistId) : null),
    enabled: !!artistId
  });

  const updateMutation = useMutation({
    mutationFn: (body: Parameters<typeof Artists.update>[1]) => {
      if (!artistId) throw new Error('Artista no encontrado');
      return Artists.update(artistId, body);
    },
    onSuccess: () => {
      setIsDirty(false);
      qc.invalidateQueries({ queryKey: ['artist', artistId] });
      analytics.capture('artist_profile_saved', { platform: 'mobile', action: 'update' });
      Alert.alert('Listo', 'Perfil actualizado');
      router.back();
    },
    onError: (err) => {
      Alert.alert('Error', err instanceof Error ? err.message : 'No se pudo actualizar el perfil');
    }
  });

  useEffect(() => {
    if (artistQuery.data) {
      setName(artistQuery.data.name || '');
      setBio(artistQuery.data.bio || '');
      setImageUrl(artistQuery.data.imageUrl || '');
      setSelectedGenreIds(artistQuery.data.genreIds || []);
      setInstagramHandle(artistQuery.data.instagramHandle || '');
      setSpotifyUrl(artistQuery.data.spotifyUrl || '');
    }
  }, [artistQuery.data]);

  const handleToggleGenre = useCallback((genreId: string) => {
    setSelectedGenreIds(prev =>
      prev.includes(genreId)
        ? prev.filter(id => id !== genreId)
        : [...prev, genreId]
    );
    setIsDirty(true);
  }, []);

  const handleGenreReady = useCallback((genre: ReadyGenre) => {
    setReadyGenres(prev => (prev.some(item => item.id === genre.id) ? prev : [...prev, genre]));
    setSelectedGenreIds(prev => (prev.includes(genre.id) ? prev : [...prev, genre.id]));
    setIsDirty(true);
  }, []);

  const handleUpdateProfile = useCallback(async () => {
    if (!name.trim()) {
      Alert.alert('Validación', 'El nombre artístico es obligatorio');
      return;
    }
    const activeGenreIds = new Set(genreOptions.map((genre) => genre.id));
    const unavailableGenreIds = selectedGenreIds.filter((genreId) => !activeGenreIds.has(genreId));
    if (unavailableGenreIds.length > 0) {
      Alert.alert(
        'Géneros no disponibles',
        'El perfil conserva géneros históricos que ya no pueden seleccionarse. Elimínalos o elige reemplazos vigentes antes de guardar.',
      );
      return;
    }

    updateMutation.mutate({
      name: name.trim(),
      bio: bio.trim() || null,
      imageUrl: imageUrl.trim() || null,
      genreIds: selectedGenreIds,
      instagramHandle: instagramHandle.trim() || null,
      spotifyUrl: spotifyUrl.trim() || null
    });
  }, [name, bio, imageUrl, selectedGenreIds, genreOptions, instagramHandle, spotifyUrl, updateMutation]);

  if (!artistId) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <Text style={styles.error}>Falta el ID del artista</Text>
          <TouchableOpacity style={styles.backButton} onPress={() => router.back()} accessibilityRole="button">
            <Text style={styles.backButtonText}>Volver</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (artistQuery.isLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.actionPrimary} accessibilityLabel="Cargando artista" />
        </View>
      </SafeAreaView>
    );
  }

  if (artistQuery.isError || !artistQuery.data) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <Text style={styles.error}>No se pudo cargar el artista</Text>
          <TouchableOpacity style={styles.backButton} onPress={() => router.back()} accessibilityRole="button">
            <Text style={styles.backButtonText}>Volver</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>Editar perfil de artista</Text>

        <View style={styles.field}>
          <Text style={styles.label}>Nombre artístico *</Text>
          <TextInput
            ref={nameRef}
            placeholder="Tu nombre artístico"
            accessibilityLabel="Nombre artístico, obligatorio"
            value={name}
            onChangeText={(text) => { setName(text); setIsDirty(true); }}
            style={styles.input}
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="words"
            returnKeyType="next"
            onSubmitEditing={() => bioRef.current?.focus()}
            blurOnSubmit={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Biografía</Text>
          <TextInput
            ref={bioRef}
            placeholder="Cuéntanos sobre ti..."
            accessibilityLabel="Biografía"
            value={bio}
            onChangeText={(text) => { setBio(text); setIsDirty(true); }}
            style={[styles.input, styles.bioInput]}
            placeholderTextColor={colors.textSecondary}
            multiline
            numberOfLines={4}
            returnKeyType="next"
            onSubmitEditing={() => imageUrlRef.current?.focus()}
            blurOnSubmit={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Image URL</Text>
          <TextInput
            ref={imageUrlRef}
            placeholder="https://..."
            accessibilityLabel="URL de imagen"
            value={imageUrl}
            onChangeText={(text) => { setImageUrl(text); setIsDirty(true); }}
            style={styles.input}
            placeholderTextColor={colors.textSecondary}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            onSubmitEditing={() => instagramRef.current?.focus()}
            blurOnSubmit={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Géneros</Text>
          <TouchableOpacity
            style={styles.genreSelectButton}
            onPress={() => setShowGenreSelect(!showGenreSelect)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showGenreSelect }}
            accessibilityLabel="Seleccionar géneros"
          >
            <Text style={styles.genreSelectButtonText}>
              {selectedGenreIds.length > 0 ? `${selectedGenreIds.length} seleccionados` : 'Seleccionar géneros...'}
            </Text>
          </TouchableOpacity>

          {showGenreSelect && (
            <View style={styles.genreGrid}>
              {genreOptions.map((genre) => (
                <TouchableOpacity
                  key={genre.id}
                  style={[
                    styles.genreOption,
                    selectedGenreIds.includes(genre.id) && styles.genreOptionSelected
                  ]}
                  onPress={() => handleToggleGenre(genre.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selectedGenreIds.includes(genre.id) }}
                  accessibilityLabel={genre.name}
                >
                  <Text
                    style={[
                      styles.genreOptionText,
                      selectedGenreIds.includes(genre.id) && styles.genreOptionTextSelected
                    ]}
                  >
                    {genre.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          {genreOptions.length === 0 && (
            <Text style={styles.catalogStatus}>
              {catalogSyncing ? 'Sincronizando géneros…' : 'No hay un catálogo de géneros disponible.'}
            </Text>
          )}

          <View style={styles.selectedGenresContainer}>
            {selectedGenreIds.map((genreId, idx) => {
              const activeGenre = genreOptions.find((genre) => genre.id === genreId);
              const historicalName = artistQuery.data?.genres?.[idx];
              return (
              <View key={genreId} style={styles.selectedGenreTag}>
                <Text style={styles.selectedGenreText}>
                  {activeGenre?.name ?? historicalName ?? 'Género histórico no disponible'}
                </Text>
              </View>
              );
            })}
          </View>

          <TouchableOpacity
            style={styles.suggestGenreButton}
            onPress={() => setShowGenreSuggestion(true)}
            accessibilityRole="button"
            accessibilityLabel={t('taxonomy.genre.suggest', undefined, language)}
          >
            <Text style={styles.suggestGenreButtonText}>{t('taxonomy.genre.suggest', undefined, language)}</Text>
          </TouchableOpacity>
          <MyGenreSuggestions language={language} />
          <GenreSuggestionModal
            visible={showGenreSuggestion}
            onClose={() => setShowGenreSuggestion(false)}
            onGenreReady={handleGenreReady}
            language={language}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Usuario de Instagram</Text>
          <TextInput
            ref={instagramRef}
            placeholder="@username"
            accessibilityLabel="Usuario de Instagram"
            value={instagramHandle}
            onChangeText={(text) => { setInstagramHandle(text); setIsDirty(true); }}
            style={styles.input}
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            onSubmitEditing={() => spotifyRef.current?.focus()}
            blurOnSubmit={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Spotify URL</Text>
          <TextInput
            ref={spotifyRef}
            placeholder="https://open.spotify.com/artist/..."
            accessibilityLabel="URL de Spotify"
            value={spotifyUrl}
            onChangeText={(text) => { setSpotifyUrl(text); setIsDirty(true); }}
            style={styles.input}
            placeholderTextColor={colors.textSecondary}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
          />
        </View>

        <TouchableOpacity
          style={styles.updateButton}
          onPress={handleUpdateProfile}
          disabled={updateMutation.isPending}
          accessibilityRole="button"
          accessibilityState={{ disabled: updateMutation.isPending }}
        >
          {updateMutation.isPending ? (
            <ActivityIndicator color={colors.actionPrimaryContrast} />
          ) : (
            <Text style={styles.updateButtonText}>Actualizar perfil</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type ScreenColors = ReturnType<typeof useAppTheme>['colors'];

const createStyles = (c: ScreenColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.canvas },
  content: { paddingHorizontal: 16, paddingVertical: 16, paddingBottom: 24 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '700', color: c.textPrimary, marginBottom: 20 },
  error: { fontSize: 14, color: c.danger, marginBottom: 12 },
  backButton: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, backgroundColor: c.actionPrimary },
  backButtonText: { color: c.actionPrimaryContrast, fontSize: 14, fontWeight: '700' },
  field: { marginBottom: 16 },
  label: { fontSize: 12, fontWeight: '600', color: c.textSecondary, marginBottom: 6, textTransform: 'uppercase' },
  input: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: c.textPrimary },
  bioInput: { textAlignVertical: 'top' },
  genreSelectButton: { minHeight: 44, justifyContent: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
  genreSelectButtonText: { fontSize: 14, color: c.textPrimary },
  genreGrid: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 8, padding: 8, marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  genreOption: { minHeight: 44, flex: 0.5, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 6, backgroundColor: c.surfaceMuted, borderWidth: 1, borderColor: c.borderSubtle, alignItems: 'center' },
  genreOptionSelected: { backgroundColor: c.selected, borderColor: c.actionPrimary },
  genreOptionText: { fontSize: 12, fontWeight: '500', color: c.textSecondary },
  genreOptionTextSelected: { color: c.actionPrimary, fontWeight: '600' },
  selectedGenresContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  selectedGenreTag: { backgroundColor: c.selected, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16 },
  selectedGenreText: { fontSize: 12, fontWeight: '600', color: c.actionPrimary },
  catalogStatus: { marginTop: 8, color: c.textSecondary, fontSize: 13 },
  suggestGenreButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 4 },
  suggestGenreButtonText: { color: c.actionPrimary, fontSize: 14, fontWeight: '700' },
  updateButton: { backgroundColor: c.actionPrimary, paddingVertical: 12, borderRadius: 8, alignItems: 'center', marginTop: 16 },
  updateButtonText: { color: c.actionPrimaryContrast, fontSize: 14, fontWeight: '700' }
});
