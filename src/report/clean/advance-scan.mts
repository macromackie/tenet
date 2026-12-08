/** Advances the ANSI escape scanner by one Unicode character. */
import { BELL_CHAR, CONTROL_FINAL_PATTERN, CSI_CHAR, ESCAPE_CHAR, STRING_OPENERS, type ScanState, type ScanStep } from './constants.mts';

type AdvancePlainInput = { readonly character: string };
type AdvanceEscapeInput = { readonly character: string };
type AdvanceControlInput = { readonly character: string };
type AdvanceStringInput = { readonly character: string };
type AdvanceStringEscapeInput = { readonly character: string };

/** Input of `advanceScan`. */
type AdvanceScanInput = { readonly character: string; readonly scan: ScanState };

function advancePlain({ character }: AdvancePlainInput): ScanStep {
  if (character === ESCAPE_CHAR) {
    return { isKept: false, next: 'escape' };
  }

  if (character === CSI_CHAR) {
    return { isKept: false, next: 'control' };
  }

  return { isKept: true, next: 'plain' };
}

function advanceEscape({ character }: AdvanceEscapeInput): ScanStep {
  if (character === '[') {
    return { isKept: false, next: 'control' };
  }

  if (STRING_OPENERS.has(character)) {
    return { isKept: false, next: 'string' };
  }

  return { isKept: false, next: 'plain' };
}

function advanceControl({ character }: AdvanceControlInput): ScanStep {
  if (CONTROL_FINAL_PATTERN.test(character)) {
    return { isKept: false, next: 'plain' };
  }

  return { isKept: false, next: 'control' };
}

function advanceString({ character }: AdvanceStringInput): ScanStep {
  if (character === BELL_CHAR) {
    return { isKept: false, next: 'plain' };
  }

  if (character === ESCAPE_CHAR) {
    return { isKept: false, next: 'string_escape' };
  }

  return { isKept: false, next: 'string' };
}

function advanceStringEscape({ character }: AdvanceStringEscapeInput): ScanStep {
  if (character === '\\') {
    return { isKept: false, next: 'plain' };
  }

  return { isKept: false, next: 'string' };
}

/** Advances the escape scanner by one character and reports whether that character is printable text. */
export function advanceScan({ character, scan }: AdvanceScanInput): ScanStep {
  switch (scan) {
    case 'plain': {
      return advancePlain({ character });
    }
    case 'escape': {
      return advanceEscape({ character });
    }
    case 'control': {
      return advanceControl({ character });
    }
    case 'string': {
      return advanceString({ character });
    }
    case 'string_escape': {
      return advanceStringEscape({ character });
    }
  }
}
