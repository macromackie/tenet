/** Focused soundness tests for `fixTargets`: ungoverned helper edits, unreceipted Bug A re-checks, and `fixed-surface` fail-closed. */

import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { type FixContext, fixTargets } from 'tenet/lead';
import type { Contract, Decision, Keeper } from 'tenet/protocol';
import { makeProject } from '../../sandbox/index.mts';
import { buildClause, buildEmitter, buildFakeAgent, buildLeadContract, buildReadTool, buildSubmitted } from '../find/index.mts';

const UNUSED = { kind: 'no_model', message: 'unused' } as const;

type KeeperCheckInput = Parameters<Keeper['check']>[0];
type BuildEditPatchInput = Readonly<{ find: string; path: string; replace: string }>;

type BuildContextInput = Readonly<{
  contracts: readonly Contract[];
  keeper: Keeper;
  outcomes: readonly ReturnType<typeof buildSubmitted>[];
  root: string;
  runChecks?: FixContext['runChecks'];
}>;

async function refuseUnused(): Promise<typeof UNUSED> {
  return await Promise.resolve(UNUSED);
}

function buildEditPatch({ find, path, replace }: BuildEditPatchInput): ReturnType<typeof buildSubmitted> {
  return buildSubmitted({ submitted: { edits: [{ find, path, replace }], summary: `edit ${path}` } });
}

function buildStaticKeeper(decide: (input: KeeperCheckInput) => readonly Decision[]): Keeper {
  async function check(input: KeeperCheckInput): Promise<readonly Decision[]> {
    const decisions = decide(input);

    return await Promise.resolve(decisions);
  }

  return {
    answer: refuseUnused,
    check,
    maintain: refuseUnused,
    sharpen: refuseUnused,
  };
}

function buildTestFixContext({ contracts, keeper, outcomes, root, runChecks }: BuildContextInput): FixContext {
  const agent = buildFakeAgent({ outcomes });
  const { read } = buildReadTool();

  function readKeeper(): Keeper {
    return keeper;
  }

  return {
    contracts,
    model: 'lead/model',
    read,
    readKeeper,
    root,
    run: read,
    runAgent: agent.runAgent,
    ...(runChecks !== undefined && { runChecks }),
    runSuite: Option.none(),
  };
}

function buildViolatingTrackerKeeper(): Readonly<{ checkedClauses: readonly string[]; keeper: Keeper }> {
  const checkedClauses: string[] = [];

  const keeper = buildStaticKeeper(({ clauses }) => {
    checkedClauses.push(...clauses);

    return clauses.map((id) => ({ clause: id, findings: [], state: 'violated', why: 'still wrong after helper edit' }));
  });

  return { checkedClauses, keeper };
}

/** Editing an ungoverned helper file never bypasses verifying `target.contract` and `target.clause`. */
async function checkUngovernedHelperEditVerifiesTargetContract(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/helper.ts': 'export const rate = 2;\n', 'src/refunds.ts': 'import { rate } from "./helper";\nexport const total = rate;\n' } });
  const clause = buildClause({ sentence: 'Total is one.', source: { from: 'spec', type: 'derived' } });
  const contract = buildLeadContract({ clauses: [clause], governed: ['src/refunds.ts'], name: 'refunds' });
  const { checkedClauses, keeper } = buildViolatingTrackerKeeper();
  const badHelperPatch = buildEditPatch({ find: 'rate = 2', path: 'src/helper.ts', replace: 'rate = 3' });
  const fixContext = buildTestFixContext({ contracts: [contract], keeper, outcomes: [badHelperPatch, badHelperPatch, badHelperPatch], root });
  const emitter = buildEmitter();
  const report = await fixTargets({ context: fixContext, emit: emitter.emit, targets: [{ clause, contract, findings: [] }] });
  const hasCheckedClause = checkedClauses.includes(clause.id);

  assert.deepEqual([report.kept.length, report.dropped.length, hasCheckedClause], [0, 1, true]);
}

function buildUnreceiptedContract(): Readonly<{ contract: Contract; firstBug: Contract['clauses'][number]; secondBug: Contract['clauses'][number] }> {
  const firstBug = buildClause({ sentence: 'First calculation rounds down.', source: { from: 'spec', type: 'derived' } });
  const secondBug = buildClause({ sentence: 'Second calculation doubles.', source: { from: 'spec', type: 'derived' } });
  const base = buildLeadContract({ clauses: [firstBug, secondBug], governed: ['src/calc.ts'], name: 'calc' });
  const receipt = { clauses: { [firstBug.id]: { checks: [], sentence: 'a', settled_by: 'none' as const } }, contract: 'calc', schema: 'tenet.receipt/1' as const };

  return { contract: { ...base, receipt }, firstBug, secondBug };
}

type BuildDecisionInput = Readonly<{ clauseId: string; hasFixed: boolean }>;

function buildHoldingDecision({ clauseId, hasFixed }: BuildDecisionInput): Decision {
  if (hasFixed) {
    return { clause: clauseId, findings: [], state: 'holds', why: 'ok' };
  }

  return { clause: clauseId, findings: [], state: 'violated', why: 'broken' };
}

function buildTwoBugKeeper(firstBugId: string): Readonly<{ checked: readonly (readonly string[])[]; keeper: Keeper }> {
  const checked: (readonly string[])[] = [];

  const keeper = buildStaticKeeper(({ clauses, tree }) => {
    checked.push(clauses);

    const replacements = (tree.case?.edits ?? []).map((edit) => edit.replace);
    const hasFirstFix = replacements.some((text) => text.includes('fixedFirst'));
    const hasSecondFix = replacements.some((text) => text.includes('fixedSecond'));

    return clauses.map((clauseId) => {
      if (clauseId === firstBugId) {
        return buildHoldingDecision({ clauseId, hasFixed: hasFirstFix });
      }

      return buildHoldingDecision({ clauseId, hasFixed: hasSecondFix });
    });
  });

  return { checked, keeper };
}

function buildTwoBugPatches(): readonly ReturnType<typeof buildSubmitted>[] {
  const firstPatch = buildEditPatch({ find: 'brokenFirst', path: 'src/calc.ts', replace: 'fixedFirst' });
  const secondPatch = buildEditPatch({ find: 'brokenSecond', path: 'src/calc.ts', replace: 'fixedSecond' });

  return [firstPatch, secondPatch];
}

/** Bug B's patch always re-checks Bug A (fixed earlier in the run) even when Bug A has no script/reading receipt entry. */
async function checkSecondBugRechecksUnreceiptedFirstBug(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/calc.ts': 'export const partFirst = brokenFirst;\nexport const partSecond = brokenSecond;\n' } });
  const { contract, firstBug, secondBug } = buildUnreceiptedContract();
  const { checked, keeper } = buildTwoBugKeeper(firstBug.id);
  const outcomes = buildTwoBugPatches();
  const fixContext = buildTestFixContext({ contracts: [contract], keeper, outcomes, root });
  const emitter = buildEmitter();
  const report = await fixTargets({ context: fixContext, emit: emitter.emit, targets: [{ clause: firstBug, contract, findings: [] }, { clause: secondBug, contract, findings: [] }] });
  const lastCheckSorted = (checked.at(-1) ?? []).toSorted();
  const expectedSorted = [firstBug.id, secondBug.id].toSorted();

  assert.deepEqual([report.kept.length, lastCheckSorted], [outcomes.length, expectedSorted]);
}

function buildSurfaceContracts(): Readonly<{ contracts: readonly Contract[]; targetClause: Contract['clauses'][number]; targetContract: Contract }> {
  const targetClause = buildClause({ sentence: 'Refund rounds down.', source: { from: 'spec', type: 'derived' } });
  const targetContract = buildLeadContract({ clauses: [targetClause], governed: ['src/refunds.ts'], name: 'refunds' });
  const surfaceClause = buildClause({ sentence: 'No existing name or path in the fixed surface changes.', source: { type: 'stated' } });
  const surfaceContract = buildLeadContract({ clauses: [surfaceClause], governed: ['src/refunds.ts'], name: 'fixed-surface' });

  return { contracts: [targetContract, surfaceContract], targetClause, targetContract };
}

type RunFixedSurfaceAttemptInput = Readonly<{ root: string; runChecks?: FixContext['runChecks'] }>;

async function runFixedSurfaceAttempt({ root, runChecks }: RunFixedSurfaceAttemptInput): Promise<string> {
  const { contracts, targetClause, targetContract } = buildSurfaceContracts();
  const patch = buildEditPatch({ find: 'Math.ceil(x)', path: 'src/refunds.ts', replace: 'Math.floor(x)' });
  const keeper = buildStaticKeeper(({ clauses }) => clauses.map((id) => ({ clause: id, findings: [], state: 'holds', why: 'ok' })));
  const fixContext = buildTestFixContext({ contracts, keeper, outcomes: [patch, patch, patch], root, ...(runChecks !== undefined && { runChecks }) });
  const emitter = buildEmitter();
  const report = await fixTargets({ context: fixContext, emit: emitter.emit, targets: [{ clause: targetClause, contract: targetContract, findings: [] }] });

  assert.equal(report.kept.length, 0);

  return report.dropped[0]?.reason ?? '';
}

async function runEmptyChecks(): Promise<readonly []> {
  return await Promise.resolve([]);
}

/** `fixed-surface` fails closed (never silently passes) when `runChecks` is absent or no script check is runnable. */
async function checkFixedSurfaceFailsClosed(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/refunds.ts': 'export const cap = (x: number) => Math.ceil(x);\n' } });
  const reasonWithoutRunner = await runFixedSurfaceAttempt({ root });
  const reasonWithoutChecks = await runFixedSurfaceAttempt({ root, runChecks: runEmptyChecks });

  assert.match(reasonWithoutRunner, /fixed-surface/v);
  assert.match(reasonWithoutChecks, /no runnable script check/v);
}

void describe('lead fixTargets soundness', () => {
  void it('verifies target.contract even when the patch only edits an ungoverned helper file', async (context) => await checkUngovernedHelperEditVerifiesTargetContract(context));
  void it('re-checks previously fixed Bug A during Bug B verification even without a receipt entry', async (context) => await checkSecondBugRechecksUnreceiptedFirstBug(context));
  void it('fails closed for fixed-surface when runChecks is missing or has no runnable script checks', async (context) => await checkFixedSurfaceFailsClosed(context));
});
