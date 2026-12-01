/** The keeper's `write` tool: writes a file under its own `assets/checks/`, or its `assets/notes.md`. */
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';
import { Option, Schema } from 'effect';
import { ToolError } from '../../agent/index.mts';
import { readContractPath } from '../../cases/index.mts';
import { type Contract, type Emit, isPackOwned, type Tool } from '../../protocol/index.mts';
import type { CheckClaims } from './check-claims.mts';
import { checkNotes } from './check-notes.mts';

/** Check scripts may be run directly. */
const CHECK_MODE = 0o755;

const WriteArguments = Schema.Struct({ content: Schema.String, path: Schema.String });

const decodeArguments = Schema.decodeUnknownOption(WriteArguments, { onExcessProperty: 'error' });

const WRITE_PARAMETERS = {
  additionalProperties: false,
  properties: {
    content: { description: 'The whole new content of the file.', type: 'string' },
    path: { description: 'Relative to your assets folder: `notes.md`, or a path under `checks/`.', type: 'string' },
  },
  required: ['path', 'content'],
  type: 'object',
} as const satisfies Readonly<Record<string, unknown>>;

const WRITE_DESCRIPTION =
  'Writes a file of your own contract: `notes.md` (under 16 KiB) or a check under `checks/`. Nothing else may be written. A contract synced unedited from a pack may write only `notes.md`.';

/**
 * Input of `createWriteTool`. `claims` records which job wrote each check file in this run, and `owner` names this
 * tool's job there.
 */
type CreateWriteToolInput = {
  readonly claims: CheckClaims;
  readonly contract: Contract;
  readonly emit: Emit;
  readonly owner: string;
  readonly root: string;
};

type ReadTargetInput = { readonly content: string; readonly contract: Contract; readonly path: string };

/** Returns the path under `assets/` that a call may write, or throws why it may not. */
function readTarget({ content, contract, path }: ReadTargetInput): string {
  const inside = normalize(path);

  if (inside === 'notes.md') {
    checkNotes({ content, current: contract.notes ?? '' });

    return inside;
  }

  if (!inside.startsWith(`checks${sep}`) || inside.split(sep).includes('..')) {
    throw new ToolError({ message: 'you may write only notes.md or a file under checks/' });
  }

  if (isPackOwned({ contract })) {
    throw new ToolError({ message: 'your checks come from your pack and only a sync replaces them; you may write only notes.md' });
  }

  return inside;
}

type SaveFileInput = CreateWriteToolInput & { readonly content: string; readonly target: string };

/** Writes the file and makes a check executable. Returns the path from the project root. */
async function saveFile({ content, contract, root, target }: SaveFileInput): Promise<string> {
  const path = join(contract.dir, 'assets', target);
  const file = readContractPath({ contract, path: `assets/${target}`, root });
  const folder = dirname(file);

  await mkdir(folder, { recursive: true });
  await writeFile(file, content, 'utf-8');

  if (target !== 'notes.md') {
    await chmod(file, CHECK_MODE);
  }

  return path;
}

/**
 * Creates the `write` tool of one keeper. Each write emits `wrote` with the path from the project root. A check file
 * that another owner wrote first in this run is refused, so parallel sharpens never overwrite each other's files.
 */
export function createWriteTool(tool: CreateWriteToolInput): Tool {
  async function execute(input: { readonly arguments: unknown }): Promise<string> {
    const call = decodeArguments(input.arguments);

    if (Option.isNone(call)) {
      throw new ToolError({ message: 'the arguments do not match the write schema' });
    }

    const target = readTarget({ ...call.value, contract: tool.contract });

    if (target !== 'notes.md' && !tool.claims.canWrite({ owner: tool.owner, path: target })) {
      throw new ToolError({ message: 'a check of another clause wrote this file in this run; write yours under another name' });
    }

    tool.claims.claim({ owner: tool.owner, path: target });

    const path = await saveFile({ ...tool, content: call.value.content, target });

    tool.emit({ event: 'wrote', path });

    return `wrote ${path}`;
  }

  return { description: WRITE_DESCRIPTION, execute, name: 'write', parameters: WRITE_PARAMETERS };
}
