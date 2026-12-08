/** Stripping unquoted `#` comments from one TOML line. */
import { type TomlQuoteState, updateTomlQuote } from './step-toml-quote.mts';

/** Input of `stripTomlComment`. */
type StripTomlCommentInput = { readonly line: string };

/** Strip an unquoted `#` comment from one TOML line. */
export function stripTomlComment({ line }: StripTomlCommentInput): string {
  let state: TomlQuoteState = { inDouble: false, inSingle: false };

  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index] ?? '';

    if (ch === '\\' && state.inDouble) {
      index += 1;
      continue;
    }

    if (ch === '#' && !state.inDouble && !state.inSingle) {
      return line.slice(0, index);
    }

    state = updateTomlQuote({ ch, state });
  }

  return line;
}
