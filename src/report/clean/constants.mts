/** Constants and character classifiers for stripping escapes, controls, and bidirectional overrides. */

/** The spaces a tab becomes when cleaning a source line. */
export const TAB_SPACES = '    ';

/** The display columns a tab occupies. */
export const TAB_COLUMNS = 4;

/** The escape character that starts an ANSI sequence. */
export const ESCAPE_CHAR = '\u{1B}';

/** The one-character C1 control sequence introducer. */
export const CSI_CHAR = '\u{9B}';

/** The bell character, which terminates an operating system command. */
export const BELL_CHAR = '\u{7}';

/** Bidirectional formatting characters, which can make text read differently than it runs. */
export const BIDI_CONTROLS: ReadonlySet<string> = new Set([
  '\u{061C}',
  '\u{200E}',
  '\u{200F}',
  '\u{202A}',
  '\u{202B}',
  '\u{202C}',
  '\u{202D}',
  '\u{202E}',
  '\u{2066}',
  '\u{2067}',
  '\u{2068}',
  '\u{2069}',
]);

/** The control characters that text keeps: tab, line feed, and carriage return. */
export const KEPT_CONTROLS: ReadonlySet<string> = new Set(['\t', '\n', '\r']);

/** Characters that open a string escape command after ESC. */
export const STRING_OPENERS: ReadonlySet<string> = new Set([']', 'P', 'X', '^', '_']);

/** Pattern matching a Unicode control character (category Cc). */
export const CONTROL_PATTERN = /^\p{Cc}$/v;

/** Pattern matching a Unicode whitespace character. */
export const WHITESPACE_PATTERN = /^\p{White_Space}$/v;

/** Pattern matching the final byte of an ANSI CSI sequence (`0x40..=0x7E`). */
export const CONTROL_FINAL_PATTERN = /^[\u{40}-\u{7E}]$/v;

/** Pattern matching trailing Unicode whitespace. */
export const TRAILING_WHITESPACE_PATTERN = /\p{White_Space}+$/v;

/** Pattern matching runs of Unicode whitespace. */
export const WHITESPACE_RUN_PATTERN = /\p{White_Space}+/v;

/** Where the escape scanner is inside a sequence. */
export type ScanState = 'control' | 'escape' | 'plain' | 'string' | 'string_escape';

/** One step of the escape scanner: its next state and whether the character is kept as text. */
export type ScanStep = { readonly isKept: boolean; readonly next: ScanState };
