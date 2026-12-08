/** Builds an in-memory `SourceLines` provider with filler lines before each file's starting line number. */
import { createMapSources, type SourceLines } from 'tenet/report';

/** One file entry: project-relative path, 1-based starting line, and lines from there onward. */
type SourceFileEntry = {
  readonly firstLine: number;
  readonly lines: readonly string[];
  readonly path: string;
};

/** Input of `buildSources`. */
type BuildSourcesInput = { readonly files: readonly SourceFileEntry[] };

const COMMENT_PREFIX = '// line ';

/** Builds a `SourceLines` provider backed by synthetic files matching `build_sources` in Rust tests. */
export function buildSources({ files }: BuildSourcesInput): SourceLines {
  const fileTexts = new Map<string, string>();

  for (const entry of files) {
    const filler: string[] = [];

    for (let number = 1; number < entry.firstLine; number += 1) {
      const text = `${COMMENT_PREFIX}${String(number)}`;

      filler.push(text);
    }

    const joined = [...filler, ...entry.lines].join('\n');

    fileTexts.set(entry.path, joined);
  }

  return createMapSources({ files: fileTexts });
}
