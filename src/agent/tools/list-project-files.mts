/** Lists project files by glob, without the paths a tool may not see. */
import type { Option } from 'effect';
import type { ToolFiles } from './open-tool-files.mts';
import { resolveProjectFile } from './resolve-project-file.mts';

/** Input of `listProjectFiles`. */
type ListProjectFilesInput = {
  readonly files: ToolFiles;
  readonly hidden: readonly string[];
  readonly maxFiles: number;
  readonly own: Option.Option<string>;
  readonly pattern: string;
};

/** Up to `maxFiles` files that match, sorted, and whether more matched. */
type ListedFiles = { readonly files: readonly string[]; readonly hasMore: boolean };

/** Lists the regular files of the tree that match `pattern` and that a tool may see. */
export async function listProjectFiles(input: ListProjectFilesInput): Promise<ListedFiles> {
  const found: string[] = [];

  for await (const path of input.files.listPaths({ pattern: input.pattern })) {
    const resolved = await resolveProjectFile({ ...input, path });

    if ('path' in resolved) {
      found.push(path);
    }

    if (found.length > input.maxFiles) {
      break;
    }
  }

  const sorted = found.toSorted();

  return { files: sorted.slice(0, input.maxFiles), hasMore: found.length > input.maxFiles };
}
