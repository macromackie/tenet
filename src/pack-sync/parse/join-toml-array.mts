/** Joining continuation lines of a multi-line `[...]` TOML array value. */
import { stripTomlComment } from './strip-toml-comment.mts';

/** Input of `joinTomlArray`. */
type JoinTomlArrayInput = { readonly initial: string; readonly lines: readonly string[]; readonly start: number };

/** Join continuation lines while `initial` starts with `[` and has not yet ended with `]`. */
export function joinTomlArray({ initial, lines, start }: JoinTomlArrayInput): { readonly nextIndex: number; readonly value: string } {
  let value = initial;
  let index = start;

  while (value.startsWith('[') && !value.endsWith(']') && index < lines.length) {
    const more = stripTomlComment({ line: lines[index] ?? '' }).trim();

    value = `${value} ${more}`;
    index += 1;
  }

  return { nextIndex: index, value };
}
