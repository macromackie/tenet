/** Searches project files for a regular expression. */
import { readFile, stat } from 'node:fs/promises';
import type { Option } from 'effect';
import { listProjectFiles } from './list-project-files.mts';
import type { ToolFiles } from './open-tool-files.mts';

/** Files larger than this are not searched. */
const MAX_SEARCH_BYTES = 1_048_576;

/** At most this many files are searched. */
const MAX_SEARCH_FILES = 5_000;

/** Input of `searchProjectFiles`. */
type SearchProjectFilesInput = {
  readonly files: ToolFiles;
  readonly glob: string;
  readonly hidden: readonly string[];
  readonly maxMatches: number;
  readonly own: Option.Option<string>;
  readonly pattern: RegExp;
};

type SearchFileInput = { readonly files: ToolFiles; readonly path: string; readonly pattern: RegExp };

type FilterMatchesInput = { readonly path: string; readonly pattern: RegExp; readonly text: string };

function filterMatches({ path, pattern, text }: FilterMatchesInput): readonly string[] {
  const matches: string[] = [];
  const lines = text.split('\n');
  const numbered = lines.entries();

  for (const [index, line] of numbered) {
    if (pattern.test(line)) {
      const number = index + 1;
      const label = number.toString();

      matches.push(`${path}:${label}: ${line}`);
    }
  }

  return matches;
}

async function searchFile({ files, path, pattern }: SearchFileInput): Promise<readonly string[]> {
  const file = await files.findFile({ path });
  const info = await stat(file);

  if (info.size > MAX_SEARCH_BYTES) {
    return [];
  }

  const text = await readFile(file, 'utf-8');

  return filterMatches({ path, pattern, text });
}

type CollectMatchesInput = SearchProjectFilesInput & { readonly paths: readonly string[] };

async function collectMatches({ files, maxMatches, paths, pattern }: CollectMatchesInput): Promise<readonly string[]> {
  const matches: string[] = [];

  for (const path of paths) {
    // oxlint-disable-next-line no-await-in-loop -- Files are searched one at a time, so the search stops at the limit.
    const found = await searchFile({ files, path, pattern });

    matches.push(...found);

    if (matches.length > maxMatches) {
      break;
    }
  }

  return matches;
}

/** Returns up to `maxMatches` matching lines as `path:line: text`, and says when more matched. */
export async function searchProjectFiles(input: SearchProjectFilesInput): Promise<string> {
  const listed = await listProjectFiles({ ...input, maxFiles: MAX_SEARCH_FILES, pattern: input.glob });
  const matches = await collectMatches({ ...input, paths: listed.files });

  if (matches.length === 0) {
    return 'no match';
  }

  const shown = matches.slice(0, input.maxMatches);

  if (matches.length > input.maxMatches) {
    return [...shown, `(more than ${String(input.maxMatches)} matches; narrow the pattern or the glob)`].join('\n');
  }

  return shown.join('\n');
}
