import { Platform, Share } from 'react-native';

import type { DirectoryEntityType } from '../api/directory';
import { PUBLIC_EVENT_ORIGIN } from './eventSharing';

const publicSections: Record<DirectoryEntityType, string> = {
  profile: 'directorio',
  classified: 'clasificados',
  event: 'eventos',
  venue: 'venues',
};

export function shareDirectoryEntry(
  title: string,
  kind: DirectoryEntityType,
  identifier: string,
  canonicalPath?: string | null,
) {
  // Some directory profiles are backed by the public artist page.
  const path = kind === 'profile' && canonicalPath && /^\/artista\/[1-9]\d*$/.test(canonicalPath)
    ? canonicalPath
    : `/${publicSections[kind]}/${encodeURIComponent(identifier)}`;
  const url = `${PUBLIC_EVENT_ORIGIN}${path}`;
  const message = `${title} — TDF`;
  return Share.share(Platform.OS === 'android' ? { message: `${message}\n${url}` } : { message, url });
}
