/** The project `read` tool: read lines of a file, list files by glob, or search by pattern. */
import { relative } from 'node:path';
import { Option, Schema } from 'effect';
import type { ViewLayers } from '../../cases/index.mts';
import type { Tool } from '../../protocol/index.mts';
import { listProjectFiles } from './list-project-files.mts';
import { openToolFiles, type ToolFiles } from './open-tool-files.mts';
import { readProjectLines } from './read-project-lines.mts';
import { resolveProjectFile } from './resolve-project-file.mts';
import { searchProjectFiles } from './search-project-files.mts';
import { ToolError } from './tool-error.mts';

/** The limits on one call of `read`, which keep one answer small enough for the model's context. */
const READ_LIMITS = { files: 400, lines: 400, matches: 100 } as const satisfies Readonly<Record<string, number>>;

const OptionalLine = Schema.OptionFromOptionalKey(Schema.Int);
const OptionalText = Schema.OptionFromOptionalKey(Schema.String);

const ReadArguments = Schema.Struct({
  end_line: OptionalLine,
  glob: OptionalText,
  path: OptionalText,
  pattern: OptionalText,
  start_line: OptionalLine,
});

type ReadArguments = typeof ReadArguments.Type;

const decodeArguments = Schema.decodeUnknownOption(ReadArguments, { onExcessProperty: 'error' });

const READ_PARAMETERS = {
  additionalProperties: false,
  properties: {
    end_line: { description: 'Last line to read, 1-based.', minimum: 1, type: 'integer' },
    glob: { description: 'Lists files that match this glob, or limits a search to them.', type: 'string' },
    path: { description: 'A file to read, relative to the project root.', type: 'string' },
    pattern: { description: 'A JavaScript regular expression to search for, line by line.', type: 'string' },
    start_line: { description: 'First line to read, 1-based. Defaults to 1.', minimum: 1, type: 'integer' },
  },
  type: 'object',
} as const satisfies Readonly<Record<string, unknown>>;

const READ_DESCRIPTION = [
  'Reads project files. Give `path` (with optional `start_line` and `end_line`) to read lines of one file,',
  '`glob` alone to list files, or `pattern` (with an optional `glob`) to search.',
  `A read returns at most ${String(READ_LIMITS.lines)} lines and a search at most ${String(READ_LIMITS.matches)} matches.`,
  'Paths outside the project, `.git`, the state directory and `.env*` files are refused, except your own contract folder.',
].join(' ');

/** Input of `createReadTool`. */
type CreateReadToolInput = {
  /** A case laid over the project, which the tool reads instead of the project as it is. */
  readonly layers?: ViewLayers;
  /** A keeper's own contract folder, absolute, which it may read wherever it lies. Left out for every other agent. */
  readonly own?: string;
  /** The project root. Every path is relative to it. */
  readonly root: string;
  /** The state directory, which no call may see. */
  readonly stateDirectory: string;
};

type ExecuteReadInput = { readonly files: ToolFiles; readonly hidden: readonly string[]; readonly own: Option.Option<string>; readonly read: ReadArguments };

/** Input of `readLines`: one call of the tool, as for `executeRead`. */
type ReadLinesInput = ExecuteReadInput;

async function readLines({ files, hidden, own, read }: ReadLinesInput): Promise<string> {
  const path = Option.getOrElse(read.path, () => '');
  const resolved = await resolveProjectFile({ files, hidden, own, path });

  if ('refused' in resolved) {
    return resolved.refused;
  }

  const startLine = Option.getOrElse(read.start_line, () => 1);
  const endLine = Option.getOrElse(read.end_line, () => Number.MAX_SAFE_INTEGER);

  return await readProjectLines({ endLine, files, maxLines: READ_LIMITS.lines, path: resolved.path, startLine });
}

/** Input of `listFiles`: one call of the tool, as for `executeRead`. */
type ListFilesInput = ExecuteReadInput;

async function listFiles({ files, hidden, own, read }: ListFilesInput): Promise<string> {
  const pattern = Option.getOrElse(read.glob, () => '**/*');
  const listed = await listProjectFiles({ files, hidden, maxFiles: READ_LIMITS.files, own, pattern });

  if (listed.files.length === 0) {
    return 'no file matches';
  }

  if (listed.hasMore) {
    return [...listed.files, `(more than ${String(READ_LIMITS.files)} files; narrow the glob)`].join('\n');
  }

  return listed.files.join('\n');
}

/** Input of `searchFiles`: one call of the tool, as for `executeRead`. */
type SearchFilesInput = ExecuteReadInput;

async function searchFiles({ files, hidden, own, read }: SearchFilesInput): Promise<string> {
  const glob = Option.getOrElse(read.glob, () => '**/*');
  const source = Option.getOrElse(read.pattern, () => '');
  const pattern = new RegExp(source, 'v');

  return await searchProjectFiles({ files, glob, hidden, maxMatches: READ_LIMITS.matches, own, pattern });
}

async function executeRead(input: ExecuteReadInput): Promise<string> {
  const { read } = input;

  if (Option.isSome(read.pattern)) {
    return await searchFiles(input);
  }

  if (Option.isSome(read.path)) {
    return await readLines(input);
  }

  if (Option.isSome(read.glob)) {
    return await listFiles(input);
  }

  throw new ToolError({ message: 'give a path, a glob or a pattern' });
}

/**
 * Creates the `read` tool for one project. The state directory is hidden when it lies inside the project. A keeper's
 * own contract folder stays readable wherever it lies, so a private keeper reads its own files and nothing else of
 * the state directory. With `layers`, the tool reads the case's view: its own files where it has them and the project's
 * files that the view shows elsewhere, without a copy of the project.
 */
export function createReadTool({ layers, own, root, stateDirectory }: CreateReadToolInput): Tool {
  const hidden = [relative(root, stateDirectory)];
  const ownFolder = Option.fromUndefinedOr(own);
  const laid = Option.fromUndefinedOr(layers);
  const files = openToolFiles({ layers: laid, root });

  async function execute(input: { readonly arguments: unknown }): Promise<string> {
    const read = decodeArguments(input.arguments);

    if (Option.isNone(read)) {
      throw new ToolError({ message: 'the arguments do not match the read schema' });
    }

    return await executeRead({ files, hidden, own: ownFolder, read: read.value });
  }

  return { description: READ_DESCRIPTION, execute, name: 'read', parameters: READ_PARAMETERS };
}
