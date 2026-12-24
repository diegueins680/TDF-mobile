import type { ScanOutcome } from './ticketCheckInScan';

/** A result the person can act on, for example opening the page a QR links to. */
export type ScanResult = ScanOutcome & { action?: { label: string; onPress: () => void } };

/**
 * What a scanner reads and what it does with each code. The scanner owns the
 * camera, the de-dupe gate and the typed-code field; the program owns the
 * meaning of a code and the copy.
 */
export type ScanProgram = {
  title: string;
  hint: string;
  counter: string;
  closeLabel: string;
  manualLabel: string;
  manualPlaceholder: string;
  manualInvalid: string;
  manualSubmit: string;
  noPermission: string;
  /** The code in a scanned or typed value, or null when the program does not handle it. */
  read: (raw: string) => string | null;
  pending: (code: string) => ScanOutcome;
  /** Acts on one code. `counted` adds one to the session counter. */
  run: (code: string) => Promise<{ outcome: ScanResult; counted: boolean }>;
  rejected: (code: string, err: unknown, afterUnconfirmed: boolean) => ScanOutcome;
  unreadable: () => ScanOutcome;
};
