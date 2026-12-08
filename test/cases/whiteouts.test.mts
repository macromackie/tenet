/** `listWhiteouts` skips recursing into dependency and build directories while leaving them visible in overlays. */
import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Effect, Option } from 'effect';
import { buildLayers, createViewTracker, listWhiteouts } from 'tenet/cases';

/** Writes the sample project tree used by the whiteout walk test. */
async function writeTree(root: string): Promise<void> {
  const folders = ['.git', '.contracts/demo/assets/cases', 'node_modules/pkg/.git', 'target/debug/.git'];

  async function createFolder(folder: string): Promise<void> {
    const folderPath = join(root, folder);

    await mkdir(folderPath, { recursive: true });
  }

  const createFolders = Effect.forEach(folders, (folder) => Effect.promise(async () => await createFolder(folder)), { concurrency: 1 });

  await Effect.runPromise(createFolders);

  const files: readonly (readonly [string, string])[] = [
    ['.git/HEAD', 'ref\n'],
    ['.contracts/demo/assets/receipt.json', '{}\n'],
    ['node_modules/pkg/.git/HEAD', 'ignored\n'],
    ['target/debug/.git/HEAD', 'ignored\n'],
  ];

  async function writeEntry(entry: readonly [string, string]): Promise<void> {
    const [rel, body] = entry;
    const filePath = join(root, rel);

    await writeFile(filePath, body);
  }

  const writeFiles = Effect.forEach(files, (entry) => Effect.promise(async () => await writeEntry(entry)), { concurrency: 1 });

  await Effect.runPromise(writeFiles);
}

/** Creates a temporary directory with the sample tree and schedules its removal after the test. */
async function makeTempProject(context: TestContext): Promise<string> {
  const tempRoot = tmpdir();
  const prefix = join(tempRoot, 'tenet-whiteouts-');
  const root = await mkdtemp(prefix);

  context.after(async () => await rm(root, { force: true, recursive: true }));
  await writeTree(root);

  return root;
}

/** Creates a temp project with `.git`, `.contracts` answers, and large dependency/build trees. */
async function checkSkipsDependencyAndBuildTrees(context: TestContext): Promise<void> {
  const root = await makeTempProject(context);
  const tracker = createViewTracker();
  const stateDirectory = join(root, '.tenet');
  const tree = Option.none();
  const layers = await buildLayers({ edits: [], root, scope: '', stateDirectory, tracker, tree });

  try {
    const whiteouts = await listWhiteouts({ layers });

    assert.deepEqual(whiteouts, ['.contracts/demo/assets/cases', '.contracts/demo/assets/receipt.json', '.git']);
  } finally {
    await layers.dispose();
  }
}

void describe('listWhiteouts', () => {
  void it('hides project .git and exam answers without recursing into node_modules or target', async (context) => await checkSkipsDependencyAndBuildTrees(context));
});
