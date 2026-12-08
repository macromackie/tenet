/** Wraps sanitized text to a maximum character width without breaking quoted phrases. */
import { cleanLine, countChars } from '../../clean/index.mts';

const PAIR = 2;
const WHITESPACE_RUN_PATTERN = /\p{White_Space}+/v;

type SplitQuotedUnitsInput = { readonly text: string };
type CountQuotesInput = { readonly word: string };
type AppendUnitInput = { readonly isOpen: boolean; readonly units: readonly string[]; readonly word: string };
type WrapState = { readonly current: string; readonly lines: readonly string[] };
type PushWrappedUnitInput = { readonly state: WrapState; readonly unit: string; readonly width: number };

/** Input of `wrapText`. */
type WrapTextInput = { readonly text: string; readonly width: number };

function countQuotes({ word }: CountQuotesInput): number {
  let quotes = 0;

  for (const character of word) {
    if (character === '"') {
      quotes += 1;
    }
  }

  return quotes;
}

function appendUnit({ isOpen, units, word }: AppendUnitInput): readonly string[] {
  const last = units.at(-1);

  if (isOpen && last !== undefined) {
    return [...units.slice(0, -1), `${last} ${word}`];
  }

  return [...units, word];
}

/** Splits cleaned text into word units, keeping each double-quoted phrase together as one unit. */
function splitQuotedUnits({ text }: SplitQuotedUnitsInput): readonly string[] {
  let units: readonly string[] = [];
  let isOpen = false;
  const words = text.split(WHITESPACE_RUN_PATTERN).filter((word) => word.length > 0);

  for (const word of words) {
    units = appendUnit({ isOpen, units, word });

    if (countQuotes({ word }) % PAIR === 1) {
      isOpen = !isOpen;
    }
  }

  return units;
}

function pushWrappedUnit({ state, unit, width }: PushWrappedUnitInput): WrapState {
  if (state.current.length === 0) {
    return { current: unit, lines: state.lines };
  }

  const needed = countChars({ text: state.current }) + 1 + countChars({ text: unit });

  if (needed <= width) {
    return { current: `${state.current} ${unit}`, lines: state.lines };
  }

  return { current: unit, lines: [...state.lines, state.current] };
}

/** Wraps text from outside to `width` characters, never breaking a quoted phrase across lines. */
export function wrapText({ text, width }: WrapTextInput): readonly string[] {
  let state: WrapState = { current: '', lines: [] };
  const cleaned = cleanLine({ text });

  for (const unit of splitQuotedUnits({ text: cleaned })) {
    state = pushWrappedUnit({ state, unit, width });
  }

  if (state.current.length > 0) {
    return [...state.lines, state.current];
  }

  return state.lines;
}
