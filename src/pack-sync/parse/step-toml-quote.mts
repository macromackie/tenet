/** Tracking double-quote and single-quote nesting while scanning a single TOML line. */

/** Active quote nesting state during single-line TOML scanning. */
export type TomlQuoteState = { readonly inDouble: boolean; readonly inSingle: boolean };

/** Input of `updateTomlQuote`. */
type StepTomlQuoteInput = { readonly ch: string; readonly state: TomlQuoteState };

/** Advance single/double quote nesting for one character outside escape sequences. */
export function updateTomlQuote({ ch, state }: StepTomlQuoteInput): TomlQuoteState {
  if (ch === '"' && !state.inSingle) {
    return { inDouble: !state.inDouble, inSingle: state.inSingle };
  }

  if (ch === "'" && !state.inDouble) {
    return { inDouble: state.inDouble, inSingle: !state.inSingle };
  }

  return state;
}
