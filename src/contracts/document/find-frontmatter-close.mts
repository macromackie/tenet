/** Finding the closing `---` delimiter line index of a document's YAML frontmatter. */
import { Option } from 'effect';
import type { TextLine } from '../vocabulary/index.mts';

/** Input of `findFrontmatterClose`. */
type FindFrontmatterCloseInput = Readonly<{ lines: readonly TextLine[] }>;

/** Returns the 0-based index of the closing `---` line when `lines` open with `---`, else `Option.none()`. */
export function findFrontmatterClose({ lines }: FindFrontmatterCloseInput): Option.Option<number> {
  const first = lines[0];

  if (first?.text.trimEnd() !== '---') {
    return Option.none();
  }

  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index]?.text.trimEnd() === '---') {
      return Option.some(index);
    }
  }

  return Option.none();
}
