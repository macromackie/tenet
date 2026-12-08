import { strict as assert } from 'node:assert';
import { readdir } from 'node:fs/promises';
import { platform } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import { runSuite } from 'tenet/runner';
import { makeProject, runChecks, runIsolated } from '../sandbox/index.mts';
import { makeContract } from './make-contract.mts';

const SH = '/bin/sh';
const PRINT_LIST = [SH, '-c', 'cat "$TENET_FILES"'];
const NO_LIST = 'if printenv TENET_FILES; then exit 1; fi';

const OUTSIDE = [
  'project=$(dirname "$PWD")',
  'case "$TENET_FILES" in "$project"/*) exit 1;; esac',
  'find "$project" -name "tenet-files*" | grep -q . && exit 1',
  'echo "$TENET_FILES"',
].join('\n');

async function checkCheckOnRootScopeReads(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'b.txt': 'b\n', 'ignored/x.txt': 'x\n' } });
  // Byte order puts U+FF5E before U+1F600, which UTF-16 order would reverse.
  const governed = ['b.txt', 'src/a.txt', '\u{1F600}.txt', 'Z.txt', '\u{FF5E}.txt'];
  const contract = makeContract({ checks: { list: [PRINT_LIST] }, governed, scope: '' });
  const [first] = await runChecks({ clauses: ['list'], contract, tree: { root } });

  assert.equal(first?.output, 'Z.txt\nb.txt\nsrc/a.txt\n\u{FF5E}.txt\n\u{1F600}.txt\n');
  assert.equal(first.result, 'holds');
}

async function checkCheckOnSubfolderScopeReads(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'pkg/b.ts': 'b\n', 'pkg/src/a.ts': 'a\n' } });
  const contract = makeContract({ checks: { list: [PRINT_LIST] }, governed: ['pkg/src/a.ts', 'pkg/b.ts'], scope: 'pkg' });
  const [first] = await runChecks({ clauses: ['list'], contract, tree: { root } });

  assert.equal(first?.output, 'b.ts\nsrc/a.ts\n');
}

async function checkContractThatGovernsNothingGives(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'pkg/a.txt': 'a\n' } });
  const contract = makeContract({ checks: { list: [[SH, '-c', 'test -f "$TENET_FILES" && wc -c < "$TENET_FILES"']] }, scope: 'pkg' });
  const [first] = await runChecks({ clauses: ['list'], contract, tree: { root } });

  const count = first?.output.trim();

  assert.equal(count, '0');
}

async function checkEditCaseStillGetsList(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'pkg/a.txt': 'value 1\n' } });
  const contract = makeContract({ checks: { list: [[SH, '-c', 'cat "$TENET_FILES" a.txt']] }, governed: ['pkg/a.txt'], scope: 'pkg' });
  const bug = { edits: [{ find: 'value 1', path: 'a.txt', replace: 'value 2' }] };
  const [first] = await runChecks({ clauses: ['list'], contract, tree: { case: bug, root } });

  assert.equal(first?.output, 'a.txt\nvalue 2\n');
}

async function checkTreeCaseHasNoTenet(context: TestContext): Promise<void> {
  const files = { 'pkg/.contracts/rule/assets/cases/value/good/a.txt': 'tree\n', 'pkg/a.txt': 'project\n' };
  const root = await makeProject({ context, files });
  const contract = makeContract({ checks: { absent: [[SH, '-c', NO_LIST]] }, governed: ['pkg/a.txt'], scope: 'pkg' });
  const [first] = await runChecks({ clauses: ['absent'], contract, tree: { case: { tree: 'cases/value/good' }, root } });

  assert.equal(first?.result, 'holds', first?.output);
}

function assertListPath(output: string): void {
  if (platform === 'linux') {
    assert.equal(output, '/tmp/tenet-files.txt\n');

    return;
  }

  assert.match(output, /\/tmp\/tenet-files\.txt\n$/v);
}

async function checkListLiesOutsideProjectView(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'pkg/a.txt': 'a\n' } });
  const listed = await readdir(root, { recursive: true });
  const before = listed.toSorted();
  const contract = makeContract({ checks: { outside: [[SH, '-c', OUTSIDE]] }, governed: ['pkg/a.txt'], scope: 'pkg' });
  const [first] = await runChecks({ clauses: ['outside'], contract, tree: { root } });
  const relisted = await readdir(root, { recursive: true });
  const after = relisted.toSorted();

  assert.equal(first?.result, 'holds', first?.output);
  assertListPath(first.output);
  assert.deepEqual(after, before);
}

async function checkFixedSuiteIsNotCheck(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'a.txt': 'a\n' } });
  const result = await runSuite({ root, runIsolated, suite: NO_LIST });

  assert.equal(result.hasPassed, true, result.output);
}

/** A case that adds files lists them with the governed files, and no other run lists them. */
async function checkCaseThatAddsFilesListsThem(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'pkg/b.txt': 'value 1\n' } });
  const contract = makeContract({ checks: { list: [PRINT_LIST] }, governed: ['pkg/b.txt'], scope: 'pkg' });
  const adding = { edits: [{ find: '', path: 'c.txt', replace: 'c\n' }, { find: 'value 1', path: 'b.txt', replace: 'value 2' }, { find: '', path: 'a/new.txt', replace: 'n\n' }] };
  const editing = { edits: [{ find: 'value 1', path: 'b.txt', replace: 'value 2' }] };
  const added = await runChecks({ clauses: ['list'], contract, tree: { case: adding, root } });
  const edited = await runChecks({ clauses: ['list'], contract, tree: { case: editing, root } });
  const plain = await runChecks({ clauses: ['list'], contract, tree: { root } });
  const outputs = [added, edited, plain].map((found) => found.at(0)?.output);

  assert.deepEqual(outputs, ['a/new.txt\nb.txt\nc.txt\n', 'b.txt\n', 'b.txt\n']);
}

/** A case that adds a file no `governs` glob matches is refused before its check runs, and names the globs. */
async function checkUngovernedAddRefused(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'pkg/src/a.txt': 'a\n' } });
  const contract = makeContract({ checks: { list: [PRINT_LIST] }, governed: ['pkg/src/a.txt'], governs: ['src/**'], scope: 'pkg' });
  const adding = { edits: [{ find: '', path: 'docs/b.txt', replace: 'b\n' }] };
  const [first] = await runChecks({ clauses: ['list'], contract, tree: { case: adding, root } });

  assert.equal(first?.result, 'error');
  assert.match(first.output, /^edit 1 in "docs\/b\.txt": no governs glob of the contract \(\["src\/\*\*"\]\) matches this path; add a file only at a path that a governs glob matches$/v);
}

void describe('governed files', () => {
  // Clause (sandbox): A check is told which files its contract governs.
  void it('a check on a root scope reads the governed files, sorted by byte order', async (context) => await checkCheckOnRootScopeReads(context));
  // Clause (sandbox): A check is told which files its contract governs.
  void it('a check on a subfolder scope reads the governed files relative to the scope', async (context) => await checkCheckOnSubfolderScopeReads(context));
  // Clause (sandbox): A check is told which files its contract governs.
  void it('a contract that governs nothing gives an empty list', async (context) => await checkContractThatGovernsNothingGives(context));
  // Clause (sandbox): A check is told which files its contract governs.
  void it('an edit case still gets the list', async (context) => await checkEditCaseStillGetsList(context));
  // Clause (sandbox): A check is told which files its contract governs.
  void it('a tree case has no TENET_FILES', async (context) => await checkTreeCaseHasNoTenet(context));
  // Clause (sandbox): A check is told which files its contract governs.
  void it('the list lies outside the project view and the project is unchanged', async (context) => await checkListLiesOutsideProjectView(context));
  // Clause (sandbox): A check is told which files its contract governs.
  void it('the fixed suite is not a check and has no TENET_FILES', async (context) => await checkFixedSuiteIsNotCheck(context));
  // Clause (sandbox): A check is told which files its contract governs.
  void it('a case that adds files lists them with the governed files, and no other run lists them', async (context) => await checkCaseThatAddsFilesListsThem(context));
  // Clause contract-format/a-cases-file-lists-exam-cases-as-edits-to-the-governed-code-or (an added file must match a `governs` glob).
  void it('a case that adds a file no governs glob matches is refused before its check runs', async (context) => await checkUngovernedAddRefused(context));
});
