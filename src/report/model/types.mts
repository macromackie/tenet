/** Shared port types for reading source lines and configuring terminal output. */
import type { Option } from 'effect';

/** Input of `SourceLines.readLine`: a project-relative file path and a 1-based line number. */
export type ReadLineInput = { readonly line: number; readonly path: string };

/**
 * Reads one line of a project file for a snippet. The renderer reads no file itself: the caller answers here.
 * `Option.none()` means the line cannot be read, so the finding is printed without a snippet.
 */
export type SourceLines = { readonly readLine: (input: ReadLineInput) => Option.Option<string> };

/**
 * What the terminal rendering may use. Color is used only when `isTerminal` and `isColorAllowed` are both true.
 * Without UTF-8, `|`, `-` and `^` replace the box characters.
 */
export type Terminal = {
  readonly isColorAllowed: boolean;
  readonly isTerminal: boolean;
  readonly isUtf8: boolean;
  readonly width: number;
};
