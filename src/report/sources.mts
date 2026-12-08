/** In-memory `SourceLines` providers: an empty source and a whole-file text map. */
import { Option } from 'effect';
import { splitLines } from './clean/index.mts';
import type { ReadLineInput, SourceLines } from './model/index.mts';

/** Input of `createMapSources`. */
type CreateMapSourcesInput = { readonly files: ReadonlyMap<string, string> };

function readNoLine(): Option.Option<string> {
  return Option.none();
}

/** A `SourceLines` provider that holds no files, for reports with no snippets to draw. */
export const NO_SOURCES = { readLine: readNoLine } as const satisfies SourceLines;

/** Builds a `SourceLines` provider backed by a map of project-relative paths to file contents. */
export function createMapSources({ files }: CreateMapSourcesInput): SourceLines {
  function readLine({ line, path }: ReadLineInput): Option.Option<string> {
    if (line < 1) {
      return Option.none();
    }

    const raw = files.get(path);
    const content = Option.fromNullishOr(raw);

    return Option.flatMap(content, (text) => {
      const lines = splitLines({ text });

      return Option.fromNullishOr(lines[line - 1]);
    });
  }

  return { readLine };
}
