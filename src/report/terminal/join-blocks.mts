/** Joins non-empty terminal blocks with blank lines, trimming trailing spaces and appending a final newline. */

const TRAILING_WHITESPACE_PATTERN = /\p{White_Space}+$/v;

/** Input of `joinBlocks`. */
type JoinBlocksInput = { readonly blocks: readonly (readonly string[])[] };

/** Joins non-empty blocks one blank line apart, trimming trailing whitespace on each line and ending with `\n`. */
export function joinBlocks({ blocks }: JoinBlocksInput): string {
  const kept = blocks
    .filter((block) => block.length > 0)
    .map((block) => block.map((line) => line.replace(TRAILING_WHITESPACE_PATTERN, '')).join('\n'));

  return `${kept.join('\n\n')}\n`;
}
