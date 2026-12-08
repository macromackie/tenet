/** Tests for `tenet check` target & git-diff selection, scope ordering, and uncovered notices. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { deriveClauseId } from 'tenet/contracts';
import type { Event } from 'tenet/protocol';
import { exitCode } from 'tenet/report';
import { makeProject } from '../sandbox/index.mts';
import {
  buildContractFiles,
  buildTestEnvironment,
  runGitStep,
  runTestCheck,
  writeFiles,
} from './support/index.mts';

const AUTH_TEXT = 'Auth checks every request token.';
const AUTH_CLAUSE = deriveClauseId({ sentence: AUTH_TEXT });
const PAY_TEXT = 'Pay validates every currency code.';
const PAY_CLAUSE = deriveClauseId({ sentence: PAY_TEXT });

type HoldInput = Readonly<{ clause: string; contract: string }>;
type RootInput = Readonly<{ root: string }>;

function buildHoldEvents({ clause, contract }: HoldInput): readonly Event[] {
  return [
    { by: 'script', clause, contract, cost_usd: 0, event: 'clause', findings: [], state: 'holds' },
    { cost_usd: 0, event: 'done', ok: true, requests: 0 },
  ];
}

async function createTwoContractProject(context: TestContext): Promise<string> {
  const authFiles = buildContractFiles({
    clauses: [{ checkPath: 'checks/a.sh', exam: { settledBy: 'script' }, sentence: AUTH_TEXT }],
    governs: 'auth/**',
    name: 'auth',
  });

  const payFiles = buildContractFiles({
    clauses: [{ checkPath: 'checks/p.sh', exam: { settledBy: 'script' }, sentence: PAY_TEXT }],
    governs: 'pay/**',
    name: 'pay',
  });

  return await makeProject({
    context,
    files: {
      ...authFiles,
      ...payFiles,
      '.gitignore': '*.ignored\n',
      'README.md': '# demo\n',
      'auth/index.ts': 'export const auth = 1;\n',
      'pay/index.ts': 'export const pay = 1;\n',
    },
  });
}

async function createMainRepo({ root }: RootInput): Promise<void> {
  await runGitStep({ args: ['init', '-b', 'main'], root });
  await runGitStep({ args: ['add', '.'], root });
  await runGitStep({ args: ['commit', '-m', 'init'], root });
}

async function advanceMainAndFeature({ root }: RootInput): Promise<void> {
  await runGitStep({ args: ['checkout', '-b', 'feat'], root });
  await writeFiles({ files: { 'auth/index.ts': 'export const auth = 2;\n' }, root });
  await runGitStep({ args: ['add', 'auth/index.ts'], root });
  await runGitStep({ args: ['commit', '-m', 'auth edit'], root });
  await runGitStep({ args: ['checkout', 'main'], root });
  await writeFiles({ files: { 'pay/index.ts': 'export const pay = 9;\n' }, root });
  await runGitStep({ args: ['add', 'pay/index.ts'], root });
  await runGitStep({ args: ['commit', '-m', 'main pay edit'], root });
  await runGitStep({ args: ['checkout', 'feat'], root });
}

async function checkGitDiffSelectsOnlyChangedContractAndIgnoresGitignored(context: TestContext): Promise<void> {
  const root = await createTwoContractProject(context);

  await createMainRepo({ root });
  await runGitStep({ args: ['checkout', '-b', 'feat'], root });
  await writeFiles({ files: { 'auth/new.ts': 'export const extra = 2;\n', 'pay/skip.ignored': 'ignored\n' }, root });

  const events = buildHoldEvents({ clause: AUTH_CLAUSE, contract: 'auth' });
  const { calls, report } = await runTestCheck({ events, root });
  const names = report.contracts.map((contract) => contract.name);
  const code = exitCode({ report });

  assert.deepEqual([code, names, calls.length], [0, ['auth'], 1]);
}

async function checkMergeBaseWhenMainAdvancesAndBaseRefOverride(context: TestContext): Promise<void> {
  const root = await createTwoContractProject(context);

  await createMainRepo({ root });
  await advanceMainAndFeature({ root });

  const events = buildHoldEvents({ clause: AUTH_CLAUSE, contract: 'auth' });
  const environment = buildTestEnvironment({ baseRef: 'main' });
  const { report } = await runTestCheck({ environment, events, root });
  const names = report.contracts.map((contract) => contract.name);

  assert.deepEqual(names, ['auth']);
}

async function checkUncoveredGitNoticeAndTargetErrors(context: TestContext): Promise<void> {
  const root = await createTwoContractProject(context);

  await createMainRepo({ root });

  const clean = await runTestCheck({ root });
  const bad = await runTestCheck({ root, targets: ['nonexistent-target'] });
  const hasNotice = clean.report.notices.some((notice) => notice.includes('No file changed since the base commit'));
  const hasAllNext = clean.report.next.some((step) => step.command === 'tenet check --all');
  const badExit = exitCode({ report: bad.report });

  assert.deepEqual(
    [clean.report.contracts.length, hasNotice, hasAllNext, bad.report.failure?.code, badExit],
    [0, true, true, 'target', 3],
  );
}

async function checkNonGitAndAllSelectionIncludesEveryContract(context: TestContext): Promise<void> {
  const root = await createTwoContractProject(context);

  const events: readonly Event[] = [
    { by: 'script', clause: AUTH_CLAUSE, contract: 'auth', cost_usd: 0, event: 'clause', findings: [], state: 'holds' },
    { by: 'script', clause: PAY_CLAUSE, contract: 'pay', cost_usd: 0, event: 'clause', findings: [], state: 'holds' },
    { cost_usd: 0, event: 'done', ok: true, requests: 0 },
  ];

  const all = await runTestCheck({ events, root });
  const named = await runTestCheck({ events, root, targets: ['pay'] });
  const allNames = all.report.contracts.map((contract) => contract.name);
  const namedNames = named.report.contracts.map((contract) => contract.name);

  assert.deepEqual([allNames, namedNames], [['auth', 'pay'], ['pay']]);
}

void describe('engine check selection', () => {
  void it('selects only contracts with changed or untracked governed files and skips gitignored files', async (context) =>
    await checkGitDiffSelectsOnlyChangedContractAndIgnoresGitignored(context));
  void it('computes merge-base when main advances and honors baseRef', async (context) =>
    await checkMergeBaseWhenMainAdvancesAndBaseRefOverride(context));
  void it('emits an uncovered notice with tenet check --all and fails unknown targets with code target', async (context) =>
    await checkUncoveredGitNoticeAndTargetErrors(context));
  void it('covers all contracts outside git and narrows by explicit contract name', async (context) =>
    await checkNonGitAndAllSelectionIncludesEveryContract(context));
});
