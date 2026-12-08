/** Parsing a TOML array of string literals, supporting multi-line values and trailing commas. */
import { buildSyncError } from '../build-sync-error.mts';
import { parseTomlString } from './parse-toml-string.mts';
import { type TomlQuoteState, updateTomlQuote } from './step-toml-quote.mts';

/** Input of `parseTomlStringArray`. */
type ParseTomlStringArrayInput = { readonly path: string; readonly raw: string };

type InnerInput = { readonly inner: string };

type StepCommaInput = {
  readonly index: number;
  readonly inner: string;
  readonly state: TomlQuoteState;
};

/** Advance quote/escape scan by one step, reporting whether `index` is an unquoted comma. */
function readCommaStep({ index, inner, state }: StepCommaInput): {
  readonly isComma: boolean;
  readonly nextIndex: number;
  readonly nextState: TomlQuoteState;
} {
  const ch = inner[index] ?? '';

  if (ch === '\\' && state.inDouble) {
    return { isComma: false, nextIndex: index + 1, nextState: state };
  }

  if (ch === ',' && !state.inDouble && !state.inSingle) {
    return { isComma: true, nextIndex: index, nextState: state };
  }

  return { isComma: false, nextIndex: index, nextState: updateTomlQuote({ ch, state }) };
}

/** Locate all unquoted comma offsets in `inner`, plus `inner.length` as the final boundary. */
function findCommaOffsets({ inner }: InnerInput): readonly number[] {
  const stops: number[] = [];
  let state: TomlQuoteState = { inDouble: false, inSingle: false };

  for (let index = 0; index < inner.length; index += 1) {
    const step = readCommaStep({ index, inner, state });

    if (step.isComma) {
      stops.push(index);
    }

    index = step.nextIndex;
    state = step.nextState;
  }

  stops.push(inner.length);

  return stops;
}

/** Slice `inner` on unquoted commas, dropping empty trailing items. */
function splitArrayItems({ inner }: InnerInput): readonly string[] {
  const pieces: string[] = [];
  let start = 0;

  for (const stop of findCommaOffsets({ inner })) {
    const piece = inner.slice(start, stop).trim();

    if (piece.length > 0) {
      pieces.push(piece);
    }

    start = stop + 1;
  }

  return pieces;
}

/** Parse a TOML array of string literals, supporting multi-line values and trailing commas. */
export function parseTomlStringArray({ path, raw }: ParseTomlStringArrayInput): readonly string[] {
  const trimmed = raw.trim();

  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    const message = `expected an array of strings, got ${JSON.stringify(trimmed)}`;

    throw buildSyncError({ problem: { message, path } });
  }

  const inner = trimmed.slice(1, -1).trim();

  if (inner.length === 0) {
    return [];
  }

  const pieces = splitArrayItems({ inner });

  return pieces.map((piece) => parseTomlString({ path, raw: piece }));
}
