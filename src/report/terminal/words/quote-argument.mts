/** Shell-quotes a CLI argument when it is empty or contains characters outside safe plain tokens. */

const PLAIN_ARGUMENT_PATTERN = /^[A-Za-z0-9_\-.\/:@]+$/v;
const ESCAPED_SINGLE_QUOTE = String.raw`'\''`;

/** Input of `quoteArgument`. */
type QuoteArgumentInput = { readonly value: string };

/** Formats `value` as a shell argument, quoting with single quotes when needed. */
export function quoteArgument({ value }: QuoteArgumentInput): string {
  if (PLAIN_ARGUMENT_PATTERN.test(value)) {
    return value;
  }

  return `'${value.replaceAll("'", ESCAPED_SINGLE_QUOTE)}'`;
}
