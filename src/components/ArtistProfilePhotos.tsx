import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { ArtistPhotos, type ArtistProfilePhoto } from '../api/artistPhotos';
import { assertAuthSession, captureAuthSession, type AuthSessionBinding } from '../api/client';
import { prepareArtistPhoto, sharedPhotoUris, uploadArtistPhotoBatch } from '../lib/artistPhotoUpload';
import { MAX_SHARED_PHOTOS, type SharedPhotoBatch } from '../lib/sharedPhotoBatch';
import { useAppTheme } from '../theme/ThemeProvider';

type Props = {
  partyId: string;
  // Session of the account this gallery was opened for; uploads are bound to it.
  token: string | null | undefined;
  english: boolean;
  // Photos handed over by the Android share sheet, waiting for confirmation.
  sharedBatch: SharedPhotoBatch | null;
  onSharedBatchHandled: () => void;
};

type Progress = { done: number; total: number };

// Gallery of the artist's public profile: review what is published, add
// photos from the phone, and confirm photos shared from another app.
export function ArtistProfilePhotos({ partyId, token, english, sharedBatch, onSharedBatchHandled }: Props) {
  const { colors } = useAppTheme();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['artist-profile-photos', partyId], [partyId]);
  const photosQuery = useQuery({ queryKey, queryFn: ArtistPhotos.listMine, retry: false });
  const photos: ArtistProfilePhoto[] = photosQuery.data ?? [];
  const [progress, setProgress] = useState<Progress | null>(null);
  const [retryUris, setRetryUris] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const sharedUris = useMemo(() => (sharedBatch ? sharedPhotoUris(sharedBatch) : []), [sharedBatch]);
  const busy = progress !== null;
  const t = useCallback((es: string, en: string) => (english ? en : es), [english]);

  const upload = useCallback(async (uris: string[], fromShare: boolean) => {
    if (uris.length === 0 || busy) return;
    const sessionExpired = t('Tu sesión expiró. Inicia sesión y vuelve a intentarlo.', 'Your session expired. Sign in and try again.');
    // One binding for the whole batch: every photo goes to the account that
    // pressed the button, and the batch stops if another account takes over.
    let session: AuthSessionBinding;
    try {
      session = captureAuthSession(token);
    } catch {
      setNotice(sessionExpired);
      return;
    }
    setNotice(null);
    setProgress({ done: 0, total: uris.length });
    try {
      const result = await uploadArtistPhotoBatch(uris, {
        prepare: prepareArtistPhoto,
        upload: (photo) => ArtistPhotos.upload(photo, session),
        assertSession: () => assertAuthSession(session),
        onProgress: (done, total) => setProgress({ done, total }),
      });
      // This screen now belongs to another account (or to nobody): the
      // unsent photos and the shared batch are not offered to it.
      if (result.sessionChanged) return;
      setRetryUris(result.failedUris);
      if (result.blocked) {
        setNotice(result.blocked.status === 409
          ? t('Tu galería está llena. Quita fotos para agregar más.', 'Your gallery is full. Remove photos to add more.')
          : result.blocked.status === 403
            ? t('Tu cuenta necesita el rol de artista para publicar fotos en un perfil de artista.', 'Your account needs the artist role to publish photos on an artist profile.')
            : sessionExpired);
      } else if (result.failedUris.length > 0) {
        setNotice(t(
          `Se agregaron ${result.uploaded.length} de ${uris.length} fotos. ${result.failedUris.length} no se pudieron subir.`,
          `Added ${result.uploaded.length} of ${uris.length} photos. ${result.failedUris.length} could not be uploaded.`,
        ));
      } else {
        setNotice(t(
          `Listo: ${result.uploaded.length} foto(s) ya están en tu perfil de artista.`,
          `Done: ${result.uploaded.length} photo(s) are now on your artist profile.`,
        ));
      }
      // The shared copies stay available for "retry" until the batch is dismissed.
      if (fromShare && result.failedUris.length === 0) onSharedBatchHandled();
      await queryClient.invalidateQueries({ queryKey });
    } finally {
      setProgress(null);
    }
  }, [busy, onSharedBatchHandled, queryClient, queryKey, t, token]);

  const pickFromLibrary = useCallback(async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
      selectionLimit: MAX_SHARED_PHOTOS,
      quality: 1,
    });
    if (picked.canceled) return;
    await upload(picked.assets.map((asset) => asset.uri), false);
  }, [upload]);

  const confirmRemove = useCallback((photo: ArtistProfilePhoto) => {
    Alert.alert(
      t('Quitar foto', 'Remove photo'),
      t('La foto dejará de mostrarse en tu perfil público.', 'The photo will no longer show on your public profile.'),
      [
        { text: t('Cancelar', 'Cancel'), style: 'cancel' },
        {
          text: t('Quitar', 'Remove'),
          style: 'destructive',
          onPress: () => {
            setRemovingId(photo.appPhotoId);
            ArtistPhotos.remove(photo.appPhotoId)
              .then(() => queryClient.invalidateQueries({ queryKey }))
              .catch(() => setNotice(t('No pudimos quitar la foto. Vuelve a intentarlo.', 'We could not remove the photo. Try again.')))
              .finally(() => setRemovingId(null));
          },
        },
      ],
    );
  }, [queryClient, queryKey, t]);

  const showSharedCard = Boolean(sharedBatch) && sharedUris.length > 0 && retryUris.length === 0;
  // People without an artist profile only see this block when they shared photos.
  if (photosQuery.isError && !sharedBatch) return null;

  return (
    <View style={styles.block}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>{t('Fotos del perfil', 'Profile photos')}</Text>
      <Text style={[styles.helper, { color: colors.textSecondary }]}>
        {t('Se muestran en tu perfil público de artista.', 'Shown on your public artist profile.')}
      </Text>

      {photosQuery.isError ? (
        <Text accessibilityRole="alert" style={[styles.helper, { color: colors.textPrimary }]}>
          {t(
            'No pudimos abrir tu galería de artista. Tu cuenta necesita el rol de artista; si ya lo tienes, revisa tu conexión.',
            'We could not open your artist gallery. Your account needs the artist role; if you have it, check your connection.',
          )}
        </Text>
      ) : null}

      {showSharedCard ? (
        <View style={[styles.sharedCard, { borderColor: colors.actionPrimary }]} testID="shared-photos-card">
          <Text style={[styles.sharedTitle, { color: colors.textPrimary }]}>
            {t(`${sharedUris.length} foto(s) compartidas`, `${sharedUris.length} shared photo(s)`)}
          </Text>
          <View style={styles.grid}>
            {sharedUris.map((uri) => (
              <Image key={uri} source={{ uri }} style={styles.thumb} contentFit="cover" accessibilityIgnoresInvertColors />
            ))}
          </View>
          <TouchableOpacity
            style={[styles.primary, { backgroundColor: colors.actionPrimary }, busy && styles.disabled]}
            disabled={busy}
            onPress={() => void upload(sharedUris, true)}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>{t('Agregar a mi perfil de artista', 'Add to my artist profile')}</Text>
          </TouchableOpacity>
          <TouchableOpacity disabled={busy} onPress={onSharedBatchHandled} accessibilityRole="button" style={styles.secondary}>
            <Text style={[styles.secondaryText, { color: colors.textSecondary }]}>{t('Descartar', 'Discard')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {progress ? (
        <View style={styles.progressRow} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.actionPrimary} />
          <Text style={[styles.helper, { color: colors.textPrimary }]}>
            {t(
              `Subiendo ${Math.min(progress.done + 1, progress.total)} de ${progress.total}…`,
              `Uploading ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`,
            )}
          </Text>
        </View>
      ) : null}

      {notice ? (
        <Text accessibilityLiveRegion="polite" style={[styles.helper, { color: colors.textPrimary }]}>{notice}</Text>
      ) : null}

      {retryUris.length > 0 && !busy ? (
        <View style={styles.retryRow}>
          <TouchableOpacity
            style={[styles.primary, { backgroundColor: colors.actionPrimary }]}
            onPress={() => void upload(retryUris, Boolean(sharedBatch))}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>
              {t(`Reintentar ${retryUris.length} foto(s)`, `Retry ${retryUris.length} photo(s)`)}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.secondary}
            accessibilityRole="button"
            onPress={() => {
              setRetryUris([]);
              setNotice(null);
              if (sharedBatch) onSharedBatchHandled();
            }}
          >
            <Text style={[styles.secondaryText, { color: colors.textSecondary }]}>{t('Descartar', 'Discard')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {photos.length > 0 ? (
        <View style={styles.grid}>
          {photos.map((photo) => (
            <TouchableOpacity
              key={photo.appPhotoId}
              onPress={() => confirmRemove(photo)}
              disabled={removingId !== null}
              accessibilityRole="button"
              accessibilityLabel={t('Foto del perfil. Toca para quitarla.', 'Profile photo. Tap to remove it.')}
            >
              <Image
                source={{ uri: photo.appPublicUrl }}
                style={[styles.thumb, removingId === photo.appPhotoId && styles.disabled]}
                contentFit="cover"
                accessibilityIgnoresInvertColors
              />
            </TouchableOpacity>
          ))}
        </View>
      ) : !photosQuery.isError && !photosQuery.isLoading ? (
        <Text style={[styles.helper, { color: colors.textSecondary }]}>
          {t('Aún no hay fotos en tu perfil.', 'There are no photos on your profile yet.')}
        </Text>
      ) : null}

      {!photosQuery.isError ? (
        <TouchableOpacity
          style={[styles.outline, { borderColor: colors.actionPrimary }, busy && styles.disabled]}
          disabled={busy}
          onPress={() => void pickFromLibrary()}
          accessibilityRole="button"
        >
          <Text style={[styles.outlineText, { color: colors.actionPrimary }]}>{t('Agregar fotos', 'Add photos')}</Text>
        </TouchableOpacity>
      ) : null}
      {photos.length > 0 ? (
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          {t('Toca una foto para quitarla.', 'Tap a photo to remove it.')}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: 20, gap: 10 },
  title: { fontSize: 17, fontWeight: '700' },
  helper: { fontSize: 14, lineHeight: 20 },
  hint: { fontSize: 12 },
  sharedCard: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 10 },
  sharedTitle: { fontSize: 15, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  thumb: { width: 96, height: 96, borderRadius: 8, backgroundColor: '#1f2937' },
  primary: { minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primaryText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontSize: 14, fontWeight: '600' },
  outline: { minHeight: 48, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  outlineText: { fontSize: 15, fontWeight: '700' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  retryRow: { gap: 4 },
  disabled: { opacity: 0.5 },
});
