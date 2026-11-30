// Push metadata selects a recipient-owned notification, never an arbitrary URL.
export function notificationResponseTarget(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const localEventId = (data as Record<string, unknown>).localEventId;
  if (typeof localEventId === 'number' && Number.isSafeInteger(localEventId) && localEventId > 0) {
    // Alerts this device raised itself (tournament news, event reminders).
    const kind = (data as Record<string, unknown>).localKind;
    if (kind === 'tournament') return `/eventos/${localEventId}?torneo=1`;
    if (kind === 'reminder') return '/tickets';
  }
  const id = (data as Record<string, unknown>).notificationId;
  const valid = typeof id === 'number' ? Number.isSafeInteger(id) && id > 0
    : typeof id === 'string' && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));
  return valid ? `/notifications?notificationId=${id}` : null;
}
