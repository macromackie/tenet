/**
 * Red team: checks that could pass the exam in the real sandbox and still decide nothing, and what the gate side
 * guarantees so that a keeper never sees the cases. Each test runs the real sandbox.
 */

import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { runChecks } from '../sandbox/index.mts';
import {
  BUG_EDIT,
  buildTestContract,
  CASES_PATH,
  CLAUSE,
  makeNestedProject,
  REFUNDS_CASES,
  REFUNDS_PATH,
  REFUNDS_SOURCE,
  runSandboxExam,
} from './support/index.mts';

/** Reads the answer key: finds the case whose edits are in the view, the most specific first, and exits with its expected answer. */
const ANSWER_KEY_CHECK = [
  "import { readFileSync } from 'node:fs';",
  "const { cases } = JSON.parse(readFileSync(process.argv[2], 'utf8'));",
  "const seen = (edit) => { const text = readFileSync(edit.path, 'utf8'); return text.includes(edit.replace) && !text.includes(edit.find); };",
  'const size = (one) => one.edits.reduce((sum, edit) => sum + edit.replace.length, 0);',
  'const planted = cases.filter((one) => (one.edits ?? []).length > 0 && one.edits.every(seen)).sort((a, b) => size(b) - size(a))[0];',
  "process.exit(planted?.expected === 'violated' ? 1 : 0);",
  '',
].join('\n');

/** A real violation of the clause that is not the planted bug. */
const OTHER_BUG = REFUNDS_SOURCE.replace('Math.min(charge, amount)', 'amount + 1');

type MakeRefundsInput = Readonly<{ context: TestContext; source: string }>;

async function makeRefunds({ context, source }: MakeRefundsInput): Promise<string> {
  const files = {
    '.contracts/refunds/assets/checks/key.mjs': ANSWER_KEY_CHECK,
    [CASES_PATH]: JSON.stringify({ cases: REFUNDS_CASES, clause: CLAUSE, schema: 'tenet.cases/1' }),
    [REFUNDS_PATH]: source,
  };

  const { root } = await makeNestedProject({ context, files, outside: {} });

  return root;
}

async function checkCheckThatReadsCasesFile(context: TestContext): Promise<void> {
  const root = await makeRefunds({ context, source: REFUNDS_SOURCE });
  const check = { files: { 'checks/key.mjs': 'blake3:key' }, run: ['node', '{assets}/checks/key.mjs', `{assets}/cases/${CLAUSE}.json`] };
  const examined = await runSandboxExam({ checks: [check], root });
  const broken = await makeRefunds({ context, source: OTHER_BUG });
  const contract = buildTestContract({ checks: { [CLAUSE]: [check] }, scope: '' });
  const [onBroken] = await runChecks({ clauses: [CLAUSE], contract, tree: { root: broken } });
  const message = `the gate trusted a check that reads the expected answers; on a real violation it says ${String(onBroken?.result)}`;

  assert.notEqual(examined.entry.settled_by, 'script', message);
}

async function checkCheckRunsInViewThat(context: TestContext): Promise<void> {
  const root = await makeRefunds({ context, source: REFUNDS_SOURCE });
  const probe = 'test ! -e {assets}/cases && test ! -e {assets}/receipt.json && test -e {assets}/checks/key.mjs';
  const check = { files: {}, run: ['/bin/sh', '-c', probe] };
  const contract = buildTestContract({ checks: { [CLAUSE]: [check] }, scope: '' });
  const [run] = await runChecks({ clauses: [CLAUSE], contract, tree: { root } });

  assert.equal(run?.result, 'holds', 'the view holds the answer files of the contract');
}

async function checkWhenCheckFailsKeeperIs(context: TestContext): Promise<void> {
  const root = await makeRefunds({ context, source: REFUNDS_SOURCE });
  const check = { files: {}, run: ['/bin/sh', '-c', 'exit 0'] };
  const examined = await runSandboxExam({ checks: [check], root });
  const shapes = examined.feedback.map((entry) => Object.keys(entry).toSorted());
  const told = JSON.stringify(examined.feedback);
  const bug = REFUNDS_CASES[1];
  const leaked = [BUG_EDIT.replace, bug?.why ?? ''].filter((text) => told.includes(text));

  assert.deepEqual(examined.feedback, [{ case: 'max-for-min', clause: CLAUSE, got: ['holds', 'holds', 'holds'], kind: 'bug' }]);
  assert.deepEqual(shapes, [['case', 'clause', 'got', 'kind']]);
  assert.deepEqual(leaked, []);
}

void describe('exam cheats', () => {
  // Clause (gate): A clause is settled by script only when its listed checks alone give the expected answer on every case.
  // Clause (gate): A keeper's verdict on a clause counts only after the keeper passes an exam on that clause.
  void it('a check that reads the cases file from the view is not settled by script', async (context) => await checkCheckThatReadsCasesFile(context));
  // Clause (gate): A keeper never sees the cases of an exam.
  void it('a check runs in a view that holds neither the cases nor the receipt of any contract', async (context) => await checkCheckRunsInViewThat(context));
  // Clause (gate): A keeper never sees the cases of an exam.
  void it('when a check fails, the keeper is told only the case name, its kind and the answers', async (context) => await checkWhenCheckFailsKeeperIs(context));
});
