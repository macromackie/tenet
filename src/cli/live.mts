/** One live progress line on standard error, drawn only on a terminal. */
import type { ProgressSink, ProgressUpdate } from './operations.mts';
import type { TextWriter } from './output.mts';

/** Erases the current terminal line and returns to column 1. */
const ERASE_LINE = '\r\u{001B}[2K';
const ESCAPE_CHAR = '\u{001B}';
const BELL_CHAR = '\u{0007}';
const CSI_FINAL_PATTERN = /^[\u{0040}-\u{007E}]$/v;
const CONTROL_PATTERN = /^\p{Cc}$/v;

const BIDI_CONTROLS: ReadonlySet<string> = new Set([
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

/** Controls a single live terminal progress line on stderr. */
type LiveLine = Readonly<{
  clear: () => void;
  show: (input: ShowLiveLineInput) => void;
  sink: ProgressSink;
}>;

/** Input of `createLiveLine`. */
type CreateLiveLineInput = Readonly<{
  isEnabled: boolean;
  width: number;
  writer: TextWriter;
}>;

/** Input of `LiveLine.show`. */
type ShowLiveLineInput = Readonly<{ line: string }>;

type ScanMode = 'csi' | 'esc' | 'osc' | 'osc_esc' | 'plain';
type CharacterInput = Readonly<{ character: string }>;
type AdvanceEscapeInput = Readonly<{ character: string; mode: ScanMode }>;
type EscapeStep = Readonly<{ isKept: boolean; next: ScanMode }>;
type StripEscapesInput = Readonly<{ maxChars: number; text: string }>;
type FormatUpdateInput = Readonly<{ update: ProgressUpdate }>;

function advancePlain({ character }: CharacterInput): EscapeStep {
  if (character === ESCAPE_CHAR) {
    return { isKept: false, next: 'esc' };
  }

  return { isKept: true, next: 'plain' };
}

function advanceEsc({ character }: CharacterInput): EscapeStep {
  if (character === '[') {
    return { isKept: false, next: 'csi' };
  }

  if (character === ']') {
    return { isKept: false, next: 'osc' };
  }

  return { isKept: false, next: 'plain' };
}

function advanceCsi({ character }: CharacterInput): EscapeStep {
  if (CSI_FINAL_PATTERN.test(character)) {
    return { isKept: false, next: 'plain' };
  }

  return { isKept: false, next: 'csi' };
}

function advanceOsc({ character }: CharacterInput): EscapeStep {
  if (character === BELL_CHAR) {
    return { isKept: false, next: 'plain' };
  }

  if (character === ESCAPE_CHAR) {
    return { isKept: false, next: 'osc_esc' };
  }

  return { isKept: false, next: 'osc' };
}

function advanceOscEsc({ character }: CharacterInput): EscapeStep {
  if (character === '\\') {
    return { isKept: false, next: 'plain' };
  }

  return advanceOsc({ character });
}

function advanceEscape({ character, mode }: AdvanceEscapeInput): EscapeStep {
  switch (mode) {
    case 'plain': {
      return advancePlain({ character });
    }
    case 'esc': {
      return advanceEsc({ character });
    }
    case 'csi': {
      return advanceCsi({ character });
    }
    case 'osc': {
      return advanceOsc({ character });
    }
    case 'osc_esc': {
      return advanceOscEsc({ character });
    }
  }
}

function isHidden({ character }: CharacterInput): boolean {
  return CONTROL_PATTERN.test(character) || BIDI_CONTROLS.has(character);
}

function stripAndClamp({ maxChars, text }: StripEscapesInput): string {
  const kept: string[] = [];
  let mode: ScanMode = 'plain';

  for (const character of text) {
    const step = advanceEscape({ character, mode });

    mode = step.next;

    if (step.isKept && !isHidden({ character }) && kept.length < maxChars) {
      kept.push(character);
    }
  }

  return kept.join('');
}

function formatProgressUpdate({ update }: FormatUpdateInput): string {
  if (update.contract !== undefined) {
    return `${update.contract}  ${update.text}`;
  }

  return update.text;
}

/** Creates one live progress line on `writer`, active only when `isEnabled`, capped at `width - 1` columns. */
export function createLiveLine({ isEnabled, width, writer }: CreateLiveLineInput): LiveLine {
  let isDrawn = false;
  const maxChars = Math.max(0, width - 1);

  function show({ line }: ShowLiveLineInput): void {
    if (!isEnabled) {
      return;
    }

    const cleaned = stripAndClamp({ maxChars, text: line });

    writer.write(`${ERASE_LINE}${cleaned}`);

    isDrawn = true;
  }

  function clear(): void {
    if (!isDrawn) {
      return;
    }

    writer.write(ERASE_LINE);

    isDrawn = false;
  }

  function handleProgress(update: ProgressUpdate): void {
    const line = formatProgressUpdate({ update });

    show({ line });
  }

  return { clear, show, sink: handleProgress };
}
