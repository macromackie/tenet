/** A keeper's `read` tool reads its own contract folder wherever it lies, and nothing else of the state directory. */
import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { createReadTool } from '../../agent/index.mts';
import type { Tool } from '../../protocol/index.mts';
import { makeTempFolder } from './support/index.mts';

/** The files of a private run's state directory: the keeper's own folder, another keeper's, and run state. */
const STATE_FILES = {
  'private/.contracts/other/CONTRACT.md': 'KEY=other\n',
  'private/.contracts/rule/CONTRACT.md': '# Rule\n',
  'private/.contracts/rule/assets/cases/rule.json': 'KEY=answers\n',
  'private/.contracts/rule/assets/checks/rule.sh': 'exit 0\n',
  'private/.contracts/rule/notes.md': 'Own notes.\n',
  'verdicts.jsonl': 'KEY=verdicts\n',
} as const;

/** Where the state directory lies. */
type Place = 'inside' | 'outside';

/** Input of `openStateDirectory`. */
type OpenStateDirectoryInput = { readonly place: Place; readonly root: string };

/** The state directory: `.tenet/` of the project, or a new temp folder outside it. */
async function openStateDirectory({ place, root }: OpenStateDirectoryInput): Promise<string> {
  if (place === 'inside') {
    return join(root, '.tenet');
  }

  return await makeTempFolder();
}

/** Input of `openTool`. */
type OpenToolInput = { readonly place: Place };

/** The keeper's `read` tool, its own folder as its brief names it, and the state directory. */
type OpenedTool = { readonly own: string; readonly read: Tool; readonly stateDirectory: string };

/** Writes a project and a state directory, and opens the read tool of the keeper of `rule`. */
async function openTool({ place }: OpenToolInput): Promise<OpenedTool> {
  const root = await makeTempFolder();
  const stateDirectory = await openStateDirectory({ place, root });
  const own = join(stateDirectory, 'private/.contracts/rule');

  for (const [path, text] of Object.entries(STATE_FILES)) {
    const file = join(stateDirectory, path);
    const folder = dirname(file);

    // oxlint-disable-next-line no-await-in-loop -- Files are written in order, each into its folder.
    await mkdir(folder, { recursive: true });
    // oxlint-disable-next-line no-await-in-loop -- Files are written in order, each into its folder.
    await writeFile(file, text);
  }

  const read = createReadTool({ own, root, stateDirectory });

  return { own, read, stateDirectory };
}

/** Input of `callRead`. `folder` is the folder `path` is in. */
type CallReadInput = { readonly folder: string; readonly path: string; readonly read: Tool };

/** What a read of one path shows: the file's first line, `refused`, or `leaked` when a secret came through. */
async function callRead({ folder, path, read }: CallReadInput): Promise<string> {
  const file = join(folder, path);
  const output = await read.execute({ arguments: { path: file } });

  assert.ok(typeof output === 'string');

  if (output.includes('KEY=')) {
    return 'leaked';
  }

  if (/ is (?:inside|outside) /v.test(output)) {
    return 'refused';
  }

  return output.split('\n').at(1) ?? '';
}

/** Each file a test reads: its name, whether it is in the keeper's own folder or the state directory, and its path. */
const READS = [
  ['cases', 'own', 'assets/cases/rule.json'],
  ['check', 'own', 'assets/checks/rule.sh'],
  ['contract', 'own', 'CONTRACT.md'],
  ['notes', 'own', 'notes.md'],
  ['other', 'state', 'private/.contracts/other/CONTRACT.md'],
  ['verdicts', 'state', 'verdicts.jsonl'],
] as const;

/** Input of `listOwn`. */
type ListOwnInput = { readonly own: string; readonly read: Tool };

/** The files a glob over the keeper's own folder lists, from that folder. */
async function listOwn({ own, read }: ListOwnInput): Promise<string> {
  const pattern = join(own, '**/*');
  const listed = await read.execute({ arguments: { glob: pattern } });

  assert.ok(typeof listed === 'string');

  return listed.split('\n').map((path) => path.slice(own.length + 1)).join(' ');
}

/** Input of `readAll`. */
type ReadAllInput = OpenToolInput;

/** What the keeper sees of each file, by name, and what a glob over its own folder lists. */
async function readAll({ place }: ReadAllInput): Promise<ReadonlyMap<string, string>> {
  const { own, read, stateDirectory } = await openTool({ place });
  const shownFiles = new Map<string, string>();
  const folders = { own, state: stateDirectory } as const;

  for (const [name, base, path] of READS) {
    // oxlint-disable-next-line no-await-in-loop -- Each file is read alone.
    const shown = await callRead({ folder: folders[base], path, read });

    shownFiles.set(name, shown);
  }

  const listed = await listOwn({ own, read });

  shownFiles.set('listed', listed);

  return shownFiles;
}

async function checkPrivateKeeperReadsItsOwn(): Promise<void> {
  const inside = await readAll({ place: 'inside' });
  const outside = await readAll({ place: 'outside' });

  const expectedFiles = new Map([
    ['cases', 'refused'],
    ['check', '1: exit 0'],
    ['contract', '1: # Rule'],
    ['notes', '1: Own notes.'],
    ['other', 'refused'],
    ['verdicts', 'refused'],
    ['listed', 'CONTRACT.md assets/checks/rule.sh notes.md'],
  ]);

  assert.deepEqual({ inside, outside }, { inside: expectedFiles, outside: expectedFiles });
}

void describe('own folder', () => {
  // Clause keepers/a-keeper-has-five-tools-read-run-write-ask-and-raise
  // Clause commands/private-keeps-every-tenet-file-under-the-state-directory-and
  void it('a private keeper reads its own folder, inside or outside the project, and no other state file', async () => await checkPrivateKeeperReadsItsOwn());
});
