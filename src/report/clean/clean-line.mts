/** Strips escapes and hidden characters from text and normalizes runs of whitespace to single spaces. */
import { advanceScan } from './advance-scan.mts';
import { CONTROL_PATTERN, WHITESPACE_PATTERN, WHITESPACE_RUN_PATTERN, type ScanState } from './constants.mts';
import { isHidden } from './is-hidden.mts';

type StripCharacterInput = { readonly blank: string; readonly character: string };
type StripTextInput = { readonly blank: string; readonly text: string };

/** Input of `cleanLine`. */
type CleanLineInput = { readonly text: string };

function stripCharacter({ blank, character }: StripCharacterInput): string {
  if (WHITESPACE_PATTERN.test(character)) {
    if (CONTROL_PATTERN.test(character)) {
      return blank;
    }

    return character;
  }

  if (!CONTROL_PATTERN.test(character)) {
    return character;
  }

  return '';
}

function stripText({ blank, text }: StripTextInput): string {
  const output: string[] = [];
  let scan: ScanState = 'plain';

  for (const character of text) {
    const step = advanceScan({ character, scan });
    scan = step.next;

    if (step.isKept && !isHidden({ character })) {
      const stripped = stripCharacter({ blank, character });

      output.push(stripped);
    }
  }

  return output.join('');
}

/**
 * One line of text from outside, ready to print: escapes and controls removed, every run of whitespace
 * (line breaks included) collapsed to one space, and both ends trimmed.
 */
export function cleanLine({ text }: CleanLineInput): string {
  const stripped = stripText({ blank: ' ', text });
  const parts = stripped.split(WHITESPACE_RUN_PATTERN).filter((part) => part.length > 0);

  return parts.join(' ');
}
