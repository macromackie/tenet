/** Cleans one source line for display and maps each input character to its display column. */
import { advanceScan } from './advance-scan.mts';
import { CONTROL_PATTERN, TAB_COLUMNS, TAB_SPACES, TRAILING_WHITESPACE_PATTERN, type ScanState } from './constants.mts';
import { isHidden } from './is-hidden.mts';

type CleanCharacterResult = { readonly addedWidth: number; readonly output: string };
type CleanCharacterInput = { readonly character: string };

type SourceProgress = {
  readonly columns: readonly number[];
  readonly parts: readonly string[];
  readonly scan: ScanState;
  readonly width: number;
};

type StepSourceInput = { readonly character: string; readonly progress: SourceProgress };

/** Input of `cleanSource`. */
type CleanSourceInput = { readonly text: string };

/** Cleaned source line text and display column mapping (one entry per character plus one for the end). */
type CleanedSource = { readonly columns: readonly number[]; readonly text: string };

function cleanCharacter({ character }: CleanCharacterInput): CleanCharacterResult {
  if (character === '\t') {
    return { addedWidth: TAB_COLUMNS, output: TAB_SPACES };
  }

  if (!CONTROL_PATTERN.test(character)) {
    return { addedWidth: 1, output: character };
  }

  return { addedWidth: 0, output: '' };
}

function advanceSource({ character, progress }: StepSourceInput): SourceProgress {
  const columns = [...progress.columns, progress.width];
  const step = advanceScan({ character, scan: progress.scan });

  if (!step.isKept || isHidden({ character })) {
    return { columns, parts: progress.parts, scan: step.next, width: progress.width };
  }

  const cleaned = cleanCharacter({ character });

  return {
    columns,
    parts: [...progress.parts, cleaned.output],
    scan: step.next,
    width: progress.width + cleaned.addedWidth,
  };
}

/**
 * Cleans one source line for drawing. Tabs expand to four spaces. `columns` holds, for each character of
 * `text`, the display column where it starts, plus one final entry for the end of the line.
 */
export function cleanSource({ text }: CleanSourceInput): CleanedSource {
  let progress: SourceProgress = { columns: [], parts: [], scan: 'plain', width: 0 };

  for (const character of text) {
    progress = advanceSource({ character, progress });
  }

  return {
    columns: [...progress.columns, progress.width],
    text: progress.parts.join('').replace(TRAILING_WHITESPACE_PATTERN, ''),
  };
}
