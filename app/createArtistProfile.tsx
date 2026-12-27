import React, { useCallback, useRef, useState, useMemo } from 'react';
import { useAppTheme } from '../src/theme/ThemeProvider';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Alert, ActivityIndicator,
  KeyboardAvoidingView, Platform
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { usePreventRemove, useNavigation } from '@react-navigation/native';

import { Artists } from '../src/api/artists';
import { useAuth } from '../src/providers/AuthProvider';
import { useAnalytics } from '../src/analytics/AnalyticsProvider';
import { useUserSettings } from '../src/providers/UserSettingsProvider';

export default function CreateArtistProfileScreen() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const qc = useQueryClient();
  const { partyId: effectivePartyId, refreshSession } = useAuth();
  const analytics = useAnalytics();
  const { getCatalogItems, catalogSyncing } = useUserSettings();
  const genreOptions = getCatalogItems('genres');

  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [instagramHandle, setInstagramHandle] = useState('');
  const [spotifyUrl, setSpotifyUrl] = useState('');
  const [selectedGenreIds, setSelectedGenreIds] = useState<string[]>([]);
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

  const createMutation = useMutation({
    mutationFn: (body: Parameters<typeof Artists.create>[0]) => Artists.create(body),
    onSuccess: async () => {
      setIsDirty(false);
      await refreshSession();
      qc.invalidateQueries({ queryKey: ['artists'] });
      if (effectivePartyId) {
        qc.invalidateQueries({ queryKey: ['user-artist-profile', effectivePartyId] });
      }
      analytics.capture('artist_profile_saved', { platform: 'mobile', action: 'create' });
      Alert.alert('Perfil creado', 'Tu perfil de artista ya está publicado.');
      router.back();
    },
    onError: (err: Error) => {
      Alert.alert('No pudimos crear el perfil', err.message || 'Inténtalo de nuevo.');
    }
  });

  const toggleGenre = useCallback((genreId: string) => {
    setSelectedGenreIds(prev =>
      prev.includes(genreId) ? prev.filter(id => id !== genreId) : [...prev, genreId]
    );
    setIsDirty(true);
  }, []);

  const handleCreateProfile = useCallback(async () => {
    if (!name.trim()) {
      Alert.alert('Falta el nombre', 'Escribe tu nombre de artista.');
      return;
    }
    if (!effectivePartyId) {
      Alert.alert('Inicia sesión', 'Inicia sesión antes de crear un perfil de artista.');
      return;
    }

    createMutation.mutate({
      partyId: effectivePartyId,
      name: name.trim(),
      bio: bio.trim() || undefined,
      imageUrl: imageUrl.trim() || undefined,
      genreIds: selectedGenreIds.length > 0 ? selectedGenreIds : undefined,
      instagramHandle: instagramHandle.trim() || undefined,
      spotifyUrl: spotifyUrl.trim() || undefined
    });
  }, [name, bio, imageUrl, instagramHandle, spotifyUrl, selectedGenreIds, createMutation, effectivePartyId]);

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Crear perfil de artista</Text>
        <Text style={styles.identityText}>
          {effectivePartyId ? 'Se publicará con tu cuenta.' : 'Inicia sesión para publicar tu perfil.'}
        </Text>

        <View style={styles.field}>
          <Text style={styles.label}>Nombre de artista *</Text>
          <TextInput
            ref={nameRef}
            placeholder="Tu nombre artístico"
            value={name}
            onChangeText={(text) => { setName(text); setIsDirty(true); }}
            style={styles.input}
            placeholderTextColor={colors.textSecondary}
            returnKeyType="next"
            onSubmitEditing={() => bioRef.current?.focus()}
            blurOnSubmit={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Bio</Text>
          <TextInput
            ref={bioRef}
            placeholder="Cuéntanos sobre tu música…"
            value={bio}
            onChangeText={(text) => { setBio(text); setIsDirty(true); }}
            style={[styles.input, styles.inputMultiline]}
            multiline
            numberOfLines={4}
            placeholderTextColor={colors.textSecondary}
            returnKeyType="next"
            onSubmitEditing={() => imageUrlRef.current?.focus()}
            blurOnSubmit={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Enlace a una imagen</Text>
          <TextInput
            ref={imageUrlRef}
            placeholder="https://..."
            value={imageUrl}
            onChangeText={(text) => { setImageUrl(text); setIsDirty(true); }}
            style={styles.input}
            placeholderTextColor={colors.textSecondary}
            returnKeyType="next"
            onSubmitEditing={() => instagramRef.current?.focus()}
            blurOnSubmit={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Géneros</Text>
          <View style={styles.genreGrid}>
            {genreOptions.map(genre => (
              <TouchableOpacity
                key={genre.id}
                style={[styles.genreTag, selectedGenreIds.includes(genre.id) && styles.genreTagSelected]}
                onPress={() => toggleGenre(genre.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selectedGenreIds.includes(genre.id) }}
                accessibilityLabel={genre.name}
              >
                <Text style={[styles.genreTagText, selectedGenreIds.includes(genre.id) && styles.genreTagTextSelected]}>
                  {genre.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {genreOptions.length === 0 && (
            <Text style={styles.catalogStatus}>
              {catalogSyncing ? 'Sincronizando géneros…' : 'No hay un catálogo de géneros disponible.'}
            </Text>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Usuario de Instagram</Text>
          <TextInput
            ref={instagramRef}
            placeholder="@usuario"
            value={instagramHandle}
            onChangeText={(text) => { setInstagramHandle(text); setIsDirty(true); }}
            style={styles.input}
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
            returnKeyType="next"
            onSubmitEditing={() => spotifyRef.current?.focus()}
            blurOnSubmit={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Enlace de Spotify</Text>
          <TextInput
            ref={spotifyRef}
            placeholder="https://open.spotify.com/artist/..."
            value={spotifyUrl}
            onChangeText={(text) => { setSpotifyUrl(text); setIsDirty(true); }}
            style={styles.input}
            placeholderTextColor={colors.textSecondary}
            returnKeyType="done"
          />
        </View>

        <TouchableOpacity
          style={styles.createButton}
          onPress={handleCreateProfile}
          disabled={createMutation.isPending}
        >
          {createMutation.isPending ? (
            <ActivityIndicator color={colors.actionPrimaryContrast} />
          ) : (
            <Text style={styles.createButtonText}>Crear perfil</Text>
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
  title: { fontSize: 20, fontWeight: '700', color: c.textPrimary, marginBottom: 20 },
  identityText: { color: c.textSecondary, marginBottom: 12 },
  field: { marginBottom: 16 },
  label: { fontSize: 12, fontWeight: '600', color: c.textSecondary, marginBottom: 6, textTransform: 'uppercase' },
  input: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: c.textPrimary },
  inputMultiline: { height: 100, textAlignVertical: 'top', paddingVertical: 10 },
  genreGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  genreTag: { minHeight: 44, justifyContent: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle, borderRadius: 22, paddingHorizontal: 12, paddingVertical: 8 },
  genreTagSelected: { backgroundColor: c.actionPrimary, borderColor: c.actionPrimary },
  genreTagText: { fontSize: 12, color: c.textSecondary, fontWeight: '500' },
  genreTagTextSelected: { color: c.actionPrimaryContrast },
  catalogStatus: { marginTop: 8, color: c.textSecondary, fontSize: 13 },
  createButton: { backgroundColor: c.actionPrimary, paddingVertical: 12, borderRadius: 8, alignItems: 'center', marginTop: 16 },
  createButtonText: { color: c.actionPrimaryContrast, fontSize: 14, fontWeight: '700' }
});
