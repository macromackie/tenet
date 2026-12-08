/** Copy-on-write view copying: isolation, skipped paths, links, file times and large dependency trees. */
import { strict as assert } from 'node:assert';
import { lstat, mkdir, mkdtemp, readdir, readFile, readlink, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Effect, Option } from 'effect';
import { buildLayers, copyLayers, createViewTracker, ViewError } from 'tenet/cases';

const FIXED_EPOCH_SECONDS = 1_700_000_000.125;
const MAX_MTIME_DRIFT_MS = 1;
const PACKAGE_COUNT = 50;
const FILES_PER_PACKAGE = 20;
const WRITE_CONCURRENCY = 16;

type FileEntry = readonly [string, string];
type WriteOneFileInput = Readonly<{ body: string; filePath: string }>;
type WriteFilesInput = Readonly<{ entries: readonly FileEntry[]; root: string }>;
type MakeTempDirInput = Readonly<{ context: TestContext; prefix: string }>;

type RunInCopyViewInput<Value> = Readonly<{
  edits?: readonly Readonly<{ find: string; path: string; replace: string }>[];
  inspect: (copiedRoot: string) => Promise<Value>;
  root: string;
  scope?: string;
  stateDirectory?: string;
  tree?: string;
}>;

const SKIPPED_PROJECT_FILES: readonly FileEntry[] = [
  ['.contracts/top/CONTRACT.md', '# Top\n'],
  ['.contracts/top/assets/cases/c0/a.txt', 'top case\n'],
  ['.contracts/top/assets/receipt.json', '{}\n'],
  ['.git/HEAD', 'ref\n'],
  ['.tenet/verdicts.jsonl', '{}\n'],
  ['custom-state/run.json', '{}\n'],
  ['pkg/.contracts/rule/CONTRACT.md', '# Rule\n'],
  ['pkg/.contracts/rule/assets/cases/c1/a.txt', 'case\n'],
  ['pkg/.contracts/rule/assets/receipt.json', '{}\n'],
  ['pkg/node_modules/dep/index.js', 'dep\n'],
  ['pkg/src/old.txt', 'old\n'],
  ['replacement/new.txt', 'new\n'],
];

async function makeTempDir({ context, prefix }: MakeTempDirInput): Promise<string> {
  const tempRoot = tmpdir();
  const fullPrefix = join(tempRoot, prefix);
  const directory = await mkdtemp(fullPrefix);

  context.after(async () => {
    await rm(directory, { force: true, recursive: true });
  });

  return directory;
}

async function writeOneFile({ body, filePath }: WriteOneFileInput): Promise<void> {
  const folder = join(filePath, '..');

  await mkdir(folder, { recursive: true });
  await writeFile(filePath, body);
}

async function writeFiles({ entries, root }: WriteFilesInput): Promise<void> {
  const writing = Effect.forEach(
    entries,
    ([rel, body]) =>
      Effect.promise(async () => {
        const filePath = join(root, rel);

        await writeOneFile({ body, filePath });
      }),
    { concurrency: WRITE_CONCURRENCY, discard: true },
  );

  await Effect.runPromise(writing);
}

async function listRelativeFiles(root: string): Promise<readonly string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });

  const files = entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => {
      const absolute = join(entry.parentPath, entry.name);
      const rel = relative(root, absolute);

      return rel.split(sep).join('/');
    });

  return files.toSorted();
}

async function runInCopyView<Value>({
  edits = [],
  inspect,
  root,
  scope = '',
  stateDirectory = join(root, '.tenet'),
  tree,
}: RunInCopyViewInput<Value>): Promise<Value> {
  const tracker = createViewTracker();
  const treeOption = Option.fromUndefinedOr(tree);
  const layers = await buildLayers({ edits, root, scope, stateDirectory, tracker, tree: treeOption });

  try {
    const copied = await copyLayers({ layers });

    return await inspect(copied);
  } finally {
    await layers.dispose();
  }
}

async function checkIsolation(context: TestContext): Promise<void> {
  const root = await makeTempDir({ context, prefix: 'tenet-copy-iso-' });

  const entries: readonly FileEntry[] = [
    ['pkg/main.txt', 'original\n'],
    ['top.txt', 'top\n'],
  ];

  await writeFiles({ entries, root });

  async function inspect(copied: string): Promise<void> {
    const sourceFile = join(root, 'pkg/main.txt');
    const copyFile = join(copied, 'pkg/main.txt');
    const sourceStat = await lstat(sourceFile);
    const copyStat = await lstat(copyFile);

    await writeFile(copyFile, 'mutated\n');

    const sourceText = await readFile(sourceFile, 'utf-8');

    assert.notEqual(sourceStat.ino, copyStat.ino);
    assert.equal(copyStat.nlink, 1);
    assert.equal(sourceText, 'original\n');
  }

  await runInCopyView({ inspect, root });
}

async function checkReplacedScopeAndNestedContracts(context: TestContext): Promise<void> {
  const root = await makeTempDir({ context, prefix: 'tenet-copy-scope-' });
  const stateDirectory = join(root, 'custom-state');

  await writeFiles({ entries: SKIPPED_PROJECT_FILES, root });

  const shown = await runInCopyView({ inspect: listRelativeFiles, root, scope: 'pkg', stateDirectory, tree: 'replacement' });

  assert.deepEqual(shown, ['.contracts/top/CONTRACT.md', 'pkg/.contracts/rule/CONTRACT.md', 'pkg/new.txt', 'replacement/new.txt']);
}

async function writeLinks(root: string): Promise<void> {
  const filePath = join(root, 'nested/file.txt');
  const fileLink = join(root, 'file-link');
  const dirLink = join(root, 'dir-link');
  const brokenLink = join(root, 'broken-link');

  await writeFiles({ entries: [['nested/file.txt', 'data\n']], root });
  await utimes(filePath, FIXED_EPOCH_SECONDS, FIXED_EPOCH_SECONDS);
  await symlink('nested/file.txt', fileLink);
  await symlink('nested', dirLink);
  await symlink('/nonexistent/target', brokenLink);
}

async function readPreservedLinks(copied: string): Promise<readonly string[]> {
  const fileLink = join(copied, 'file-link');
  const dirLink = join(copied, 'dir-link');
  const brokenLink = join(copied, 'broken-link');
  const fileTarget = await readlink(fileLink);
  const dirTarget = await readlink(dirLink);
  const brokenTarget = await readlink(brokenLink);

  return [fileTarget, dirTarget, brokenTarget];
}

async function checkSymlinksAndMtime(context: TestContext): Promise<void> {
  const root = await makeTempDir({ context, prefix: 'tenet-copy-links-' });

  await writeLinks(root);

  async function inspect(copied: string): Promise<void> {
    const links = await readPreservedLinks(copied);
    const sourceFile = join(root, 'nested/file.txt');
    const copyFile = join(copied, 'nested/file.txt');
    const sourceStat = await lstat(sourceFile);
    const copyStat = await lstat(copyFile);
    const drift = Math.abs(copyStat.mtimeMs - sourceStat.mtimeMs);

    assert.deepEqual(links, ['nested/file.txt', 'nested', '/nonexistent/target']);
    assert.ok(drift < MAX_MTIME_DRIFT_MS);
  }

  await runInCopyView({ inspect, root });
}

async function checkRefusesTreeLinks(context: TestContext): Promise<void> {
  const root = await makeTempDir({ context, prefix: 'tenet-copy-refuse-' });
  const linkPath = join(root, 'case-tree/dir/escape.txt');

  const entries: readonly FileEntry[] = [
    ['case-tree/dir/file.txt', 'data\n'],
    ['pkg/main.txt', 'ok\n'],
  ];

  await writeFiles({ entries, root });
  await symlink('file.txt', linkPath);

  const tracker = createViewTracker();
  const stateDirectory = join(root, '.tenet');
  const tree = Option.some('case-tree');

  await assert.rejects(
    async () => await buildLayers({ edits: [], root, scope: 'pkg', stateDirectory, tracker, tree }),
    (error: unknown) => error instanceof ViewError && /holds a link/v.test(error.message),
  );
}

function buildLargeNodeModulesFiles(): readonly FileEntry[] {
  const entries: FileEntry[] = [
    ['.git/HEAD', 'ref\n'],
    ['.tenet/verdicts.jsonl', '{}\n'],
    ['pkg/.contracts/rule/CONTRACT.md', '# Rule\n'],
    ['pkg/.contracts/rule/assets/receipt.json', '{}\n'],
    ['pkg/src/main.txt', 'before\n'],
  ];

  for (let pkgIndex = 0; pkgIndex < PACKAGE_COUNT; pkgIndex += 1) {
    const pkgText = String(pkgIndex);

    for (let fileIndex = 0; fileIndex < FILES_PER_PACKAGE; fileIndex += 1) {
      const fileText = String(fileIndex);

      entries.push([`node_modules/pkg-${pkgText}/file-${fileText}.js`, `export const n = ${fileText};\n`]);
    }
  }

  return entries;
}

async function assertAbsent(path: string): Promise<void> {
  await assert.rejects(async () => await lstat(path));
}

async function assertSkippedAbsent(copied: string): Promise<void> {
  const gitPath = join(copied, '.git');
  const verdictsPath = join(copied, '.tenet/verdicts.jsonl');
  const receiptPath = join(copied, 'pkg/.contracts/rule/assets/receipt.json');

  await assertAbsent(gitPath);
  await assertAbsent(verdictsPath);
  await assertAbsent(receiptPath);
}

async function checkLargeNodeModulesCopy(context: TestContext): Promise<void> {
  const root = await makeTempDir({ context, prefix: 'tenet-copy-large-' });
  const edits = [{ find: 'before', path: 'src/main.txt', replace: 'after' }] as const;
  const entries = buildLargeNodeModulesFiles();

  await writeFiles({ entries, root });

  async function inspect(copied: string): Promise<void> {
    const samplePath = join(copied, 'node_modules/pkg-49/file-19.js');
    const editedPath = join(copied, 'pkg/src/main.txt');
    const originalPath = join(root, 'pkg/src/main.txt');
    const sample = await readFile(samplePath, 'utf-8');
    const edited = await readFile(editedPath, 'utf-8');
    const original = await readFile(originalPath, 'utf-8');

    assert.deepEqual([sample, edited, original], ['export const n = 19;\n', 'after\n', 'before\n']);
    await assertSkippedAbsent(copied);
  }

  await runInCopyView({ edits, inspect, root, scope: 'pkg' });
}

void describe('copyLayers APFS copy-on-write view', () => {
  // Clause (sandbox): A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('keeps copy-on-write isolation so mutating the copy never touches the source', async (context) => await checkIsolation(context));
  // Clause (sandbox): Edits and trees are applied to the view and never to the project.
  void it('hides .git, .tenet, custom state directories, contract answers and replaced scope entries', async (context) => await checkReplacedScopeAndNestedContracts(context));
  // Clause (sandbox): A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('preserves relative, directory and broken symlinks and sub-millisecond mtimes', async (context) => await checkSymlinksAndMtime(context));
  // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
  void it('refuses links in a case tree when shouldRefuseLinks is true', async (context) => await checkRefusesTreeLinks(context));
  // Clause (sandbox): A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('copies a large nested node_modules tree cleanly alongside upper-layer edits', async (context) => await checkLargeNodeModulesCopy(context));
});
