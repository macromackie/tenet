/** Writes a temporary project, and the types of the keeper recordings a test gives. */
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A recorded turn as a test writes it. */
export type KeeperTurn = { readonly calls?: readonly { readonly arguments: object; readonly tool: string }[]; readonly text?: string };

/** A recording of one keeper job. */
export type KeeperRecording = { readonly contract: string; readonly job: string; readonly turns: readonly KeeperTurn[] };

/** Input of `writeProject`. */
export type WriteProjectInput = { readonly names: readonly string[] };

/** A project root and a replay folder. */
export type WrittenProject = { readonly replay: string; readonly root: string };

type WriteSourcesInput = { readonly names: readonly string[]; readonly root: string };

/** Writes `src/<name>.ts` for each name. */
async function writeSources({ names, root }: WriteSourcesInput): Promise<void> {
  const sourceFolder = join(root, 'src');

  await mkdir(sourceFolder, { recursive: true });

  for (const name of names) {
    const file = join(sourceFolder, `${name}.ts`);

    // oxlint-disable-next-line no-await-in-loop -- Files are written one at a time.
    await writeFile(file, 'export const refund = 1;\n', 'utf-8');
  }
}

/** Writes `src/<name>.ts` for each contract under a new root, and makes an empty replay folder. */
export async function writeProject({ names }: WriteProjectInput): Promise<WrittenProject> {
  const system = tmpdir();
  const base = join(system, 'tenet-keeper-');
  const root = await mkdtemp(base);
  const replay = await mkdtemp(base);

  await writeSources({ names, root });

  return { replay, root };
}
