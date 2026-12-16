/** The name the server gives an account until its owner chooses one. */
export const ACCOUNT_PLACEHOLDER_NAME = 'Cuenta TDF';
export const MAX_ACCOUNT_NAME_CHARS = 160;

export function needsAccountName(displayName: string | null | undefined, roles: readonly string[] | undefined): boolean {
  // The fan profile route that stores the name accepts Fan and Customer.
  const canSave = (roles ?? []).some((role) => {
    const normalized = role.trim().toLowerCase();
    return normalized === 'fan' || normalized === 'customer';
  });
  return canSave && (displayName ?? '').trim() === ACCOUNT_PLACEHOLDER_NAME;
}

export function isValidAccountName(name: string): boolean {
  const trimmed = name.trim();
  // The server counts characters, not UTF-16 units.
  return trimmed.length > 0
    && Array.from(trimmed).length <= MAX_ACCOUNT_NAME_CHARS
    && trimmed !== ACCOUNT_PLACEHOLDER_NAME;
}
