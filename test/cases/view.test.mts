/** What a view shows and hides, run on every kind of view: a copy, an overlay, and the layers a keeper's reading reads. */
import { strict as assert } from 'node:assert';
import { stat, symlink } from 'node:fs/promises';
import { pid } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import type { Edit } from 'tenet/protocol';
import { makeProject, readText } from '../sandbox/index.mts';
import { countViewsOf } from '../views/index.mts';
import { createReadingDriver, createSandboxDriver, type ViewDriver } from './support/index.mts';

const FILES = {
  '.git/HEAD': 'ref\n',
  '.tenet/verdicts.jsonl': '{}\n',
  'pkg/.contracts/rule/CONTRACT.md': '# Rule\n',
  'pkg/.contracts/rule/assets/cases/rule/strict/main.txt': 'from tree\n',
  'pkg/.contracts/rule/assets/receipt.json': '{}\n',
  'pkg/src/main.txt': 'from project\n',
  'pkg/src/other.txt': 'other\n',
  'state/cache.txt': 'state\n',
  'top.txt': 'top\n',
};

const PRIVATE_FILES = {
  '.tenet/private/pkg/.contracts/rule/CONTRACT.md': '# Rule\n',
  '.tenet/private/pkg/.contracts/rule/assets/cases/rule/strict/main.txt': 'from tree\n',
  '.tenet/private/pkg/.contracts/rule/assets/checks/rule.sh': 'exit 0\n',
  '.tenet/private/pkg/.contracts/rule/assets/receipt.json': '{}\n',
  '.tenet/runs/one/state.json': '{}\n',
  '.tenet/verdicts.jsonl': '{}\n',
  'src/main.txt': 'from project\n',
};

const TREE = 'pkg/.contracts/rule/assets/cases/rule/strict';
const MAIN_EDIT: readonly Edit[] = [{ find: 'project', path: 'src/main.txt', replace: 'edit' }];
const ADD_EDITS: readonly Edit[] = [{ find: '', path: 'src/added.txt', replace: 'added\n' }, ...MAIN_EDIT];
const IMAGE = 'alpine:3.20';

const READING_DRIVER: ViewDriver = createReadingDriver();

const DRIVERS: readonly ViewDriver[] = [
  createSandboxDriver({ kind: 'copy', name: 'copy' }),
  createSandboxDriver({ kind: 'overlay', name: 'overlay' }),
  READING_DRIVER,
  createSandboxDriver({ image: IMAGE, kind: 'copy', name: 'container copy' }),
  createSandboxDriver({ image: IMAGE, kind: 'overlay', name: 'container overlay' }),
];

/** Input of one check of the suite: the driver of the kind of view, and the test's context. */
type CheckInput = Readonly<{ context: TestContext; driver: ViewDriver }>;

/** Input of `checkShowsTheProjectWithout`: one check of the suite. */
type CheckShowsTheProjectWithoutInput = CheckInput;

/** Checks that a view shows the project without .git, the state directory and the answers of any contract. */
async function checkShowsTheProjectWithout({ context, driver }: CheckShowsTheProjectWithoutInput): Promise<void> {
  const root = await makeProject({ context, files: FILES });
  const files = await driver.listFiles({ root, scope: 'pkg', stateDirectory: `${root}/state` });

  assert.deepEqual(files, ['pkg/.contracts/rule/CONTRACT.md', 'pkg/src/main.txt', 'pkg/src/other.txt', 'top.txt']);
}

/** Input of `checkKeepsLinksAsLinks`: one check of the suite. */
type CheckKeepsLinksAsLinksInput = CheckInput;

/** Checks that a view keeps links as links and file times as they are. */
async function checkKeepsLinksAsLinks({ context, driver }: CheckKeepsLinksAsLinksInput): Promise<void> {
  const root = await makeProject({ context, files: FILES });

  await symlink('top.txt', `${root}/link.txt`);

  const link = await driver.readLink({ path: 'link.txt', root, scope: 'pkg' });
  const viewTime = await driver.readMtime({ path: 'pkg/src/other.txt', root, scope: 'pkg' });
  const source = await stat(`${root}/pkg/src/other.txt`);

  const drift = Math.abs(viewTime * 1_000 - source.mtimeMs);

  assert.equal(link, 'top.txt');
  assert.ok(drift < 1);
}

/** Input of `checkReplacesTheContentOf`: one check of the suite. */
type CheckReplacesTheContentOfInput = CheckInput;

/** Checks that a view replaces the content of the scope with a tree and keeps its contracts. */
async function checkReplacesTheContentOf({ context, driver }: CheckReplacesTheContentOfInput): Promise<void> {
  const root = await makeProject({ context, files: FILES });
  const files = await driver.listFiles({ root, scope: 'pkg', tree: TREE });
  const top = await driver.readText({ path: 'top.txt', root, scope: 'pkg', tree: TREE });
  const original = await readText({ path: 'pkg/src/main.txt', root });
  const inScope = files.filter((path) => path.startsWith('pkg/'));

  assert.deepEqual(inScope, ['pkg/.contracts/rule/CONTRACT.md', 'pkg/main.txt']);
  assert.equal(top, 'top\n');
  assert.equal(original, 'from project\n');
}

/** Input of `checkWritesStayInTheView`: the driver of a kind of view that runs commands, and the project root. */
type CheckWritesStayInTheViewInput = Readonly<{ driver: ViewDriver; root: string }>;

/** Checks that a command's writes show in its view and never reach the project. */
async function checkWritesStayInTheView({ driver, root }: CheckWritesStayInTheViewInput): Promise<void> {
  const script = 'echo changed > pkg/src/other.txt && echo new > pkg/new.txt && cat pkg/src/other.txt';
  const output = await driver.writeAndRead({ edits: MAIN_EDIT, root, scope: 'pkg', script });

  assert.equal(output, 'changed\n');
  await assert.rejects(async () => await readText({ path: 'pkg/new.txt', root }));
}

/** Input of `checkShowsTheEditsAnd`: one check of the suite. */
type CheckShowsTheEditsAndInput = CheckInput;

/** Checks that a view shows the edits and never changes the project. */
async function checkShowsTheEditsAnd({ context, driver }: CheckShowsTheEditsAndInput): Promise<void> {
  const root = await makeProject({ context, files: FILES });
  const edited = await driver.readText({ edits: MAIN_EDIT, path: 'pkg/src/main.txt', root, scope: 'pkg' });

  assert.equal(edited, 'from edit\n');

  if (driver.canRunCommands) {
    await checkWritesStayInTheView({ driver, root });
  }

  const main = await readText({ path: 'pkg/src/main.txt', root });
  const other = await readText({ path: 'pkg/src/other.txt', root });

  assert.deepEqual([main, other], ['from project\n', 'other\n']);
}

/** Input of `checkLeavesNoViewFolder`: one check of the suite. */
type CheckLeavesNoViewFolderInput = CheckInput;

/** Checks that a view leaves no view folder behind. */
async function checkLeavesNoViewFolder({ context, driver }: CheckLeavesNoViewFolderInput): Promise<void> {
  const root = await makeProject({ context, files: FILES });

  await driver.listFiles({ edits: MAIN_EDIT, root, scope: 'pkg' });

  const left = await countViewsOf(pid);

  assert.equal(left, 0);
}

/** Input of `checkRefusesBadCases`: one check of the suite. */
type CheckRefusesBadCasesInput = CheckInput;

/** Checks that a view refuses a case with both edits and a tree, a scope outside the project and a missing tree. */
async function checkRefusesBadCases({ context, driver }: CheckRefusesBadCasesInput): Promise<void> {
  const root = await makeProject({ context, files: FILES });
  const both = await driver.readFailure({ edits: MAIN_EDIT, root, scope: 'pkg', tree: 'pkg' });
  const outside = await driver.readFailure({ root, scope: '../elsewhere' });
  const missing = await driver.readFailure({ root, scope: 'pkg', tree: 'missing' });

  assert.match(both, /edits or a tree, never both/v);
  assert.match(outside, /leaves the project/v);

  const left = await countViewsOf(pid);

  assert.match(missing, /is not a folder/v);
  assert.equal(left, 0);
}

/** Input of `checkRefusesAnEditThrough`: one check of the suite. */
type CheckRefusesAnEditThroughInput = CheckInput;

/** Checks that a view refuses an edit through a link that leaves the view, and an edit of a hidden file. */
async function checkRefusesAnEditThrough({ context, driver }: CheckRefusesAnEditThroughInput): Promise<void> {
  const outside = await makeProject({ context, files: { 'secret.txt': 'keep\n' } });
  const root = await makeProject({ context, files: { '.git/config': 'keep\n', 'a.txt': 'a\n' } });

  await symlink(`${outside}/secret.txt`, `${root}/escape.txt`);

  const escaped = await driver.readFailure({ edits: [{ find: 'keep', path: 'escape.txt', replace: 'gone' }], root, scope: '' });
  const hidden = await driver.readFailure({ edits: [{ find: 'keep', path: '.git/config', replace: 'gone' }], root, scope: '' });

  assert.match(escaped, /through a link/v);
  assert.match(hidden, /does not exist/v);

  const secret = await readText({ path: 'secret.txt', root: outside });

  assert.equal(secret, 'keep\n');
}

/** Input of `checkShowsAnAddedFile`. */
type CheckShowsAnAddedFileInput = CheckInput;

/** Checks that a view shows a file an edit adds, beside the edits of existing files, and the project never gets it. */
async function checkShowsAnAddedFile({ context, driver }: CheckShowsAnAddedFileInput): Promise<void> {
  const root = await makeProject({ context, files: FILES });
  const files = await driver.listFiles({ edits: ADD_EDITS, root, scope: 'pkg' });
  const added = await driver.readText({ edits: ADD_EDITS, path: 'pkg/src/added.txt', root, scope: 'pkg' });
  const main = await driver.readText({ edits: ADD_EDITS, path: 'pkg/src/main.txt', root, scope: 'pkg' });
  const inSource = files.filter((path) => path.startsWith('pkg/src/'));

  assert.deepEqual(inSource, ['pkg/src/added.txt', 'pkg/src/main.txt', 'pkg/src/other.txt']);
  assert.deepEqual([added, main], ['added\n', 'from edit\n']);
  await assert.rejects(async () => await readText({ path: 'pkg/src/added.txt', root }));
}

/** Input of `checkRefusesBadAdds`. */
type CheckRefusesBadAddsInput = CheckInput;

/** Checks that a view refuses to add a file that exists or a path it hides. */
async function checkRefusesBadAdds({ context, driver }: CheckRefusesBadAddsInput): Promise<void> {
  const root = await makeProject({ context, files: FILES });
  const existing = await driver.readFailure({ edits: [{ find: '', path: 'src/main.txt', replace: 'x\n' }], root, scope: 'pkg' });
  const hidden = await driver.readFailure({ edits: [{ find: '', path: '.git/hooks/new', replace: 'x\n' }], root, scope: '' });
  const state = await driver.readFailure({ edits: [{ find: '', path: '.tenet/new.json', replace: '{}\n' }], root, scope: '' });

  assert.match(existing, /the file already exists/v);
  assert.match(hidden, /the view hides this path/v);
  assert.match(state, /the view hides this path/v);
}

/** Input of `checkHoldsTheChecksOf`: one check of the suite. */
type CheckHoldsTheChecksOfInput = CheckInput;

/** Checks that a view holds the checks of private contracts and nothing else of the state directory. */
async function checkHoldsTheChecksOf({ context, driver }: CheckHoldsTheChecksOfInput): Promise<void> {
  const root = await makeProject({ context, files: PRIVATE_FILES });
  const expected = ['.tenet/private/pkg/.contracts/rule/CONTRACT.md', '.tenet/private/pkg/.contracts/rule/assets/checks/rule.sh'];
  const whole = await driver.listFiles({ root, scope: '' });
  const narrow = await driver.listFiles({ root, scope: '', tree: 'src' });
  const kept = [whole, narrow].map((files) => files.filter((path) => path.startsWith('.tenet')));

  assert.deepEqual(kept, [expected, expected]);
}

/** Input of `checkHoldsOutsidePrivateChecks`: one check of the suite. */
type CheckHoldsOutsidePrivateChecksInput = CheckInput;

/** Checks that a view holds the checks of a private run whose state directory lies outside the project. */
async function checkHoldsOutsidePrivateChecks({ context, driver }: CheckHoldsOutsidePrivateChecksInput): Promise<void> {
  const state = await makeProject({ context, files: { 'private/pkg/.contracts/rule/CONTRACT.md': '# Rule\n', 'private/pkg/.contracts/rule/assets/receipt.json': '{}\n', 'runs/x.json': '{}\n' } });
  const root = await makeProject({ context, files: { '.tenet/verdicts.jsonl': '{}\n', 'src/main.txt': 'from project\n' } });
  const files = await driver.listFiles({ root, scope: '', stateDirectory: state });

  assert.deepEqual(files, ['.tenet/private/pkg/.contracts/rule/CONTRACT.md', 'src/main.txt']);
}

/** Input of `runCheck`: a check of the suite, the driver it runs on, and the test's context. */
type RunCheckInput = CheckInput & Readonly<{ check: (input: CheckInput) => Promise<void> }>;

/** Run one check, or skip it where the driver's kind of view cannot run on this machine. */
async function runCheck({ check, context, driver }: RunCheckInput): Promise<void> {
  const isAvailable = await driver.isAvailable();

  if (!isAvailable) {
    context.skip(`a ${driver.name} view cannot run here`);

    return;
  }

  await check({ context, driver });
}

void describe('views', () => {
  for (const driver of DRIVERS) {
    // Clause (sandbox): A sandboxed command sees a view of the project whose writes are discarded when it ends.
    void it(`shows the project without .git, the state directory and the answers of any contract, in a ${driver.name} view`, async (context) => await runCheck({ check: checkShowsTheProjectWithout, context, driver }));
    // Clause (sandbox): A sandboxed command sees a view of the project whose writes are discarded when it ends.
    void it(`keeps links as links and file times as they are, in a ${driver.name} view`, async (context) => await runCheck({ check: checkKeepsLinksAsLinks, context, driver }));
    // Clause (sandbox): Edits and trees are applied to the view and never to the project.
    void it(`replaces the content of the scope with a tree and keeps its contracts, in a ${driver.name} view`, async (context) => await runCheck({ check: checkReplacesTheContentOf, context, driver }));
    // Clause (gate): The gate applies a case to a copy of the project and never changes the project itself.
    // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
    void it(`shows the edits and a file an edit adds, and never changes the project, in a ${driver.name} view`, async (context) => {
      await runCheck({ check: checkShowsTheEditsAnd, context, driver });
      await runCheck({ check: checkShowsAnAddedFile, context, driver });
    });
    // Clause (sandbox): A sandboxed command sees a view of the project whose writes are discarded when it ends.
    void it(`leaves no view folder behind, in a ${driver.name} view`, async (context) => await runCheck({ check: checkLeavesNoViewFolder, context, driver }));
    // Clause (commands): `--private` keeps every Tenet file under the state directory and leaves the tree untouched.
    void it(`holds the checks of private contracts and nothing else of the state directory, in a ${driver.name} view`, async (context) => await runCheck({ check: checkHoldsTheChecksOf, context, driver }));
    // Clause (commands): `--private` keeps every Tenet file under the state directory and leaves the tree untouched.
    void it(`holds the checks of a private run whose state directory lies outside the project, in a ${driver.name} view`, async (context) => await runCheck({ check: checkHoldsOutsidePrivateChecks, context, driver }));
  }

  // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
  void it('refuses a case with both edits and a tree, a scope outside the project and a missing tree', async (context) => await runCheck({ check: checkRefusesBadCases, context, driver: READING_DRIVER }));
  // Clause (gate): The gate applies a case to a copy of the project and never changes the project itself.
  // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
  void it('refuses an edit through a link that leaves the view, an edit of a hidden file, and an added file that exists or is hidden', async (context) => {
    await runCheck({ check: checkRefusesAnEditThrough, context, driver: READING_DRIVER });
    await runCheck({ check: checkRefusesBadAdds, context, driver: READING_DRIVER });
  });
});
