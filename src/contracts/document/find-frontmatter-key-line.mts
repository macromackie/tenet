/** Finding the 1-based line number of a key in `CONTRACT.md` YAML frontmatter. */
import type { TextLine } from '../vocabulary/index.mts';

/** Input of `findFrontmatterKeyLine`. */
type FindFrontmatterKeyLineInput = Readonly<{
  close: number;
  key: string;
  lines: readonly TextLine[];
}>;

/** Returns the 1-based line number of `key:` inside frontmatter `lines[1..close]`, or `1` if absent. */
export function findFrontmatterKeyLine({ close, key, lines }: FindFrontmatterKeyLineInput): number {
  const prefix = `${key}:`;

  for (let index = 1; index < close; index += 1) {
    const candidate = lines[index];

    if (candidate?.text.startsWith(prefix) === true) {
      return candidate.number;
    }
  }

  return 1;
}
