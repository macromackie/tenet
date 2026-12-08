/** Shared test constants for the report golden suite. */
import type { Terminal } from 'tenet/report';

/** The clause of the spec's diagnostic sample. */
export const TIMEOUT_CLAUSE = 'An explicit timeout of 0 disables the timeout.';

/** The clause most screens are about. */
export const REFUND_CLAUSE = 'A refund never exceeds its charge.';

/** A plain UTF-8 non-TTY terminal matching the golden files. */
export const PLAIN_TERMINAL = {
  isColorAllowed: true,
  isTerminal: false,
  isUtf8: true,
  width: 80,
} as const satisfies Terminal;
