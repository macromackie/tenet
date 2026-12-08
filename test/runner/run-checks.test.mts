import { strict as assert } from 'node:assert';
import { realpath } from 'node:fs/promises';
import { describe, it, type TestContext } from 'node:test';
import { makeProject, runChecks } from '../sandbox/index.mts';
import { makeContract } from './make-contract.mts';

const SH = '/bin/sh';

async function checkExitCodes01And(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'pkg/a.txt': 'a\n' } });
  const checks = { first: [[SH, '-c', 'exit 0']], second: [[SH, '-c', 'exit 1']], third: [[SH, '-c', 'exit 2']] };
  const contract = makeContract({ checks, scope: 'pkg' });
  const runs = await runChecks({ clauses: ['first', 'second', 'third'], contract, tree: { root } });

  const endings = runs.map((run) => [run.clause, run.result, run.exit]);
  const first = runs.at(0);

  assert.deepEqual(endings, [['first', 'holds', 0], ['second', 'violated', 1], ['third', 'error', 2]]);
  assert.deepEqual(first?.run, [SH, '-c', 'exit 0']);
}

async function checkClauseStopsAtItsFirst(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'pkg/a.txt': 'a\n' } });
  const checks = { only: [[SH, '-c', 'echo one'], [SH, '-c', 'echo two; exit 1'], [SH, '-c', 'echo three']] };
  const contract = makeContract({ checks, scope: 'pkg' });
  const runs = await runChecks({ clauses: ['only', 'unknown'], contract, tree: { root } });
  const outputs = runs.map((run) => run.output);

  assert.deepEqual(outputs, ['one\n', 'two\n']);
}

async function checkAssetsAndScopeExpandTo(context: TestContext): Promise<void> {
  const files = { 'pkg/.contracts/rule/assets/checks/check.sh': 'pwd; cat "$1"\n', 'pkg/data.txt': 'data\n' };
  const root = await makeProject({ context, files });
  const checks = { paths: [[SH, '{assets}/checks/check.sh', '{scope}/data.txt']] };
  const contract = makeContract({ checks, scope: 'pkg' });
  const [first] = await runChecks({ clauses: ['paths'], contract, tree: { root } });
  const real = await realpath(root);

  assert.equal(first?.output, `${real}/pkg\ndata\n`);
  assert.equal(first.result, 'holds');
}

async function checkTenetFindingLineBecomesFinding(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'pkg/a.txt': 'a\n' } });
  const real = await realpath(root);
  const good = JSON.stringify({ label: 'too big', line: 3, observed: '5', path: `${real}/pkg/a.txt` });
  const relative = JSON.stringify({ label: 'here', line: 1, path: 'pkg/a.txt' });
  const extra = JSON.stringify({ label: 'x', line: 1, path: 'a', surprise: true });
  const script = `echo 'TENET_FINDING: ${good}'; echo 'TENET_FINDING: ${relative}'; echo 'TENET_FINDING: ${extra}'; echo 'TENET_FINDING: {nope'; exit 1`;
  const contract = makeContract({ checks: { finding: [[SH, '-c', script]] }, scope: 'pkg' });
  const [first] = await runChecks({ clauses: ['finding'], contract, tree: { root } });

  assert.equal(first?.result, 'violated');
  assert.deepEqual(first.findings, [
    { label: 'too big', line: 3, observed: '5', path: 'pkg/a.txt' },
    { label: 'here', line: 1, path: 'pkg/a.txt' },
  ]);
}

async function checkCaseWithEditsIsApplied(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'pkg/a.txt': 'value 1\n' } });
  const contract = makeContract({ checks: { value: [['grep', '-q', 'value 1', 'a.txt']] }, scope: 'pkg' });
  const bug = { edits: [{ find: 'value 1', path: 'a.txt', replace: 'value 2' }], expected: 'violated', kind: 'bug', name: 'bug', why: 'w' } as const;
  const asIs = await runChecks({ clauses: ['value'], contract, tree: { root } });
  const edited = await runChecks({ clauses: ['value'], contract, tree: { case: bug, root } });
  const broken = await runChecks({ clauses: ['value'], contract, tree: { case: { ...bug, edits: [{ find: 'value 9', path: 'a.txt', replace: 'x' }] }, root } });

  const firsts = [asIs, edited, broken].map((runs) => runs.at(0));
  const results = firsts.map((run) => run?.result);

  assert.deepEqual(results, ['holds', 'violated', 'error']);
  assert.match(firsts[2]?.output ?? '', /edit 1 in "a.txt"/v);
}

async function checkTreeCaseReplacesScope(context: TestContext): Promise<void> {
  const files = { 'pkg/.contracts/rule/assets/cases/value/good/a.txt': 'from tree\n', 'pkg/a.txt': 'from project\n', 'pkg/b.txt': 'b\n' };
  const root = await makeProject({ context, files });
  const contract = makeContract({ checks: { value: [[SH, '-c', 'cat a.txt; test ! -e b.txt']] }, scope: 'pkg' });
  const good = { expected: 'holds', kind: 'good', name: 'good', tree: 'cases/value/good', why: 'w' } as const;
  const [first] = await runChecks({ clauses: ['value'], contract, tree: { case: good, root } });

  assert.equal(first?.output, 'from tree\n');
  assert.equal(first.result, 'holds');
}

async function checkRealToolchainsRunAsChecks(context: TestContext): Promise<void> {
  const source = "import test from 'node:test';\nimport assert from 'node:assert';\ntest('t', () => assert.ok(true));\n";
  const root = await makeProject({ context, files: { 'pkg/.contracts/rule/assets/checks/t.test.mjs': source } });
  const checks = { node: [['node', '--test', '{assets}/checks/t.test.mjs']], python: [['python3', '-c', 'import sys; sys.exit(0)']] };
  const contract = makeContract({ checks, scope: 'pkg' });
  const runs = await runChecks({ clauses: ['node', 'python'], contract, tree: { root } });
  const results = runs.map((run) => run.result);
  const outputs = runs.map((run) => run.output).join('\n');

  assert.deepEqual(results, ['holds', 'holds'], outputs);
}

void describe('run checks', () => {
  // Clause: A check exits 0 for holds and 1 for violated, and any other ending is an error.
  void it('exit codes 0, 1 and 2 map to holds, violated and error', async (context) => await checkExitCodes01And(context));
  // Clause: Checks of one contract run one after another, and different contracts run in parallel.
  void it('a clause stops at its first failing check', async (context) => await checkClauseStopsAtItsFirst(context));
  // Clause (contract-format): `receipt.json` records, for each clause, its checks, its exam result and what settles it.
  void it('{assets} and {scope} expand to paths inside the view and the scope is the working folder', async (context) => await checkAssetsAndScopeExpandTo(context));
  // Clause: A check exits 0 for holds and 1 for violated, and any other ending is an error.
  void it('a TENET_FINDING line becomes a finding and a bad one is dropped', async (context) => await checkTenetFindingLineBecomesFinding(context));
  // Clause (gate): The gate applies a case to a copy of the project and never changes the project itself.
  void it('a case with edits is applied to the view of each check', async (context) => await checkCaseWithEditsIsApplied(context));
  // Clause: Edits and trees are applied to the view and never to the project.
  void it('a tree case replaces the scope', async (context) => await checkTreeCaseReplacesScope(context));
  // Clause: Every command that a keeper, the gate or the lead runs on project code is run in the sandbox.
  void it('real toolchains run as checks: node --test and python3', async (context) => await checkRealToolchainsRunAsChecks(context));
});
