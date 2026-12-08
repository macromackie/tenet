/** Numbers lines as `path:line: text` or `line: text`. */

/** Input of `formatLines`. */
type FormatLinesInput = { readonly first: number; readonly lines: readonly string[]; readonly prefix: string };

/** Returns each line with its 1-based number, counting from `first`, after `prefix`. */
export function formatLines({ first, lines, prefix }: FormatLinesInput): readonly string[] {
  const numbered: string[] = [];

  for (const [offset, line] of lines.entries()) {
    const number = String(first + offset);

    numbered.push(`${prefix}${number}: ${line}`);
  }

  return numbered;
}
