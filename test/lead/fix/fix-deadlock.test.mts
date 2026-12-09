/** Tests for multi-bug same-contract deadlock prevention and deterministic patch acceptance. */

import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { type FixContext, fixTargets, type SuiteRun } from 'tenet/lead';
import type { CheckRun, Contract, Decision, Keeper } from 'tenet/protocol';
import { buildClause, buildEmitter, buildFakeAgent, buildLeadContract, buildReadTool } from '../find/index.mts';
import { buildFixScene, FEE_TARGET } from './build-fix-scene.mts';
import { buildPatch } from './build-patch.mts';

const FLOOR = buildPatch({ find: 'Math.ceil(cents)', replace: 'Math.floor(cents)' });
const FEE = buildPatch({ find: 'fee = 2', replace: 'fee = 3' });
const UNUSED = { kind: 'no_model', message: 'unused' } as const;

type KeeperCheckInput = Parameters<Keeper['check']>[0];
type RunChecksInput = Parameters<NonNullable<FixContext['runChecks']>>[0];
type DecidePatchClauseInput = { readonly clause: string; readonly firstId: string; readonly hasFee3: boolean; readonly hasFloor: boolean };
type BuildMultiBugKeeperInput = { readonly firstId: string };
type BuildMultiBugContractInput = { readonly firstClauseId: string; readonly firstContract: Contract };
type BuildDeterministicContractsInput = { readonly firstClause: Contract['clauses'][number]; readonly firstContract: Contract };

async function refuseUnused(): Promise<typeof UNUSED> {
  return await Promise.resolve(UNUSED);
}

function decidePatchClause({ clause, firstId, hasFee3, hasFloor }: DecidePatchClauseInput): Decision {
  if (clause === firstId) {
    if (hasFloor) {
      return { clause, findings: [], state: 'holds', why: 'fixed' };
    }

    return { clause, findings: [], state: 'violated', why: 'still ceil' };
  }

  if (clause === FEE_TARGET.clause.id) {
    if (hasFee3) {
      return { clause, findings: [], state: 'holds', why: 'fixed' };
    }

    return { clause, findings: [], state: 'violated', why: 'still fee 2' };
  }

  return { clause, findings: [], state: 'unverified', why: 'unexamined' };
}

function buildMultiBugKeeper({ firstId }: BuildMultiBugKeeperInput): Readonly<{ checked: readonly (readonly string[])[]; readKeeper: () => Keeper }> {
  const checked: (readonly string[])[] = [];

  async function check({ clauses, tree }: KeeperCheckInput): Promise<readonly Decision[]> {
    checked.push(clauses);

    const edits = tree.case?.edits ?? [];
    const hasFloor = edits.some((edit) => edit.replace.includes('Math.floor'));
    const hasFee3 = edits.some((edit) => edit.replace.includes('fee = 3'));
    const decisions = clauses.map((clause) => decidePatchClause({ clause, firstId, hasFee3, hasFloor }));

    return await Promise.resolve(decisions);
  }

  const keeper: Keeper = { answer: refuseUnused, check, maintain: refuseUnused, sharpen: refuseUnused };

  function readKeeper(): Keeper {
    return keeper;
  }

  return { checked, readKeeper };
}

function buildMultiBugContract({ firstClauseId, firstContract }: BuildMultiBugContractInput): Contract {
  const unexamined = buildClause({ sentence: 'Unexamined clause.', source: { type: 'observed' } });

  return {
    ...firstContract,
    clauses: [...firstContract.clauses, unexamined],
    receipt: {
      clauses: {
        [FEE_TARGET.clause.id]: { checks: [], sentence: 'h2', settled_by: 'reading' },
        [firstClauseId]: { checks: [], sentence: 'h1', settled_by: 'reading' },
      },
      contract: firstContract.name,
      schema: 'tenet.receipt/1',
    },
  };
}

/** Two independent bugs in the same contract (plus an unexamined clause) never deadlock each other. */
async function checkMultiBugSameContractNoDeadlock(context: TestContext): Promise<void> {
  const scene = await buildFixScene({ context, outcomes: [FLOOR, FEE], verdicts: [] });
  const [firstTarget] = scene.targets;

  assert.ok(firstTarget !== undefined);

  const contract = buildMultiBugContract({ firstClauseId: firstTarget.clause.id, firstContract: firstTarget.contract });
  const { checked, readKeeper } = buildMultiBugKeeper({ firstId: firstTarget.clause.id });
  const fixContext: FixContext = { ...scene.fixContext, contracts: [contract], readKeeper };
  const targets = [{ ...firstTarget, contract }, { ...FEE_TARGET, contract }];
  const report = await fixTargets({ context: fixContext, emit: scene.emit, targets });

  assert.deepEqual([report.kept.length, report.dropped.length], [2, 0]);
  assert.deepEqual(checked, [[firstTarget.clause.id], [FEE_TARGET.clause.id], [firstTarget.clause.id, FEE_TARGET.clause.id]]);
}

function buildDeterministicContracts({ firstClause, firstContract }: BuildDeterministicContractsInput): Readonly<{
  contracts: readonly Contract[];
  scriptContract: Contract;
  surfaceClauseId: string;
}> {
  const scriptContract: Contract = {
    ...firstContract,
    clauses: [firstClause],
    receipt: {
      clauses: { [firstClause.id]: { checks: [{ files: {}, run: ['true'] }], sentence: 'h1', settled_by: 'script' } },
      contract: firstContract.name,
      schema: 'tenet.receipt/1',
    },
  };

  const suiteClause = buildClause({ sentence: 'The fixed suite passes.', source: { type: 'stated' } });
  const suiteContract = buildLeadContract({ clauses: [suiteClause], governed: ['src/refunds.ts'], name: 'fixed-suite' });
  const surfaceClause = buildClause({ sentence: 'No existing name or path in the fixed surface changes.', source: { type: 'stated' } });
  const surfaceBase = buildLeadContract({ clauses: [surfaceClause], governed: ['src/refunds.ts'], name: 'fixed-surface' });

  const surfaceContract: Contract = {
    ...surfaceBase,
    receipt: {
      clauses: { [surfaceClause.id]: { checks: [{ files: {}, run: ['true'] }], sentence: 'h2', settled_by: 'script' } },
      contract: 'fixed-surface',
      schema: 'tenet.receipt/1',
    },
  };

  return { contracts: [scriptContract, suiteContract, surfaceContract], scriptContract, surfaceClauseId: surfaceClause.id };
}

function buildDeterministicPorts(): Readonly<{
  keeperCalls: readonly string[];
  readKeeper: () => Keeper;
  runChecks: NonNullable<FixContext['runChecks']>;
  runSuite: () => Promise<SuiteRun>;
  scriptCalls: readonly string[];
  suiteRuns: readonly number[];
}> {
  const keeperCalls: string[] = [];
  const scriptCalls: string[] = [];
  const suiteRuns: number[] = [];

  async function check({ clauses }: KeeperCheckInput): Promise<readonly Decision[]> {
    keeperCalls.push(...clauses);

    return await Promise.resolve([]);
  }

  const keeper: Keeper = { answer: refuseUnused, check, maintain: refuseUnused, sharpen: refuseUnused };

  function readKeeper(): Keeper {
    return keeper;
  }

  async function runChecks({ clauses, contract }: RunChecksInput): Promise<readonly CheckRun[]> {
    const joined = clauses.join(',');

    scriptCalls.push(`${contract.name}:${joined}`);

    const runs: readonly CheckRun[] = clauses.map((clause) => ({ clause, exit: 0, findings: [], ms: 1, output: '', result: 'holds', run: ['true'] }));

    return await Promise.resolve(runs);
  }

  async function runSuite(): Promise<SuiteRun> {
    suiteRuns.push(1);

    return await Promise.resolve({ hasPassed: true, output: 'ok' });
  }

  return { keeperCalls, readKeeper, runChecks, runSuite, scriptCalls, suiteRuns };
}

type BuildDeterministicFixContextInput = {
  readonly contracts: readonly Contract[];
  readonly ports: ReturnType<typeof buildDeterministicPorts>;
  readonly root: string;
};

function buildDeterministicFixContext({ contracts, ports, root }: BuildDeterministicFixContextInput): FixContext {
  const { read } = buildReadTool();
  const agent = buildFakeAgent({ outcomes: [FLOOR] });
  const runSuite = Option.some(ports.runSuite);

  return {
    contracts,
    model: 'lead/model',
    read,
    readKeeper: ports.readKeeper,
    root,
    run: read,
    runAgent: agent.runAgent,
    runChecks: ports.runChecks,
    runSuite,
  };
}

/** Deterministic `runChecks` and `runSuite` verify script-settled clauses, `fixed-surface`, and `fixed-suite` without calling LLM keepers. */
async function checkDeterministicAcceptanceSkipsLlmKeepers(context: TestContext): Promise<void> {
  const scene = await buildFixScene({ context, outcomes: [FLOOR], verdicts: [] });
  const [firstTarget] = scene.targets;

  assert.ok(firstTarget !== undefined);

  const built = buildDeterministicContracts({ firstClause: firstTarget.clause, firstContract: firstTarget.contract });
  const ports = buildDeterministicPorts();
  const emitter = buildEmitter();
  const fixContext = buildDeterministicFixContext({ contracts: built.contracts, ports, root: scene.root });
  const report = await fixTargets({ context: fixContext, emit: emitter.emit, targets: [{ ...firstTarget, contract: built.scriptContract }] });

  assert.deepEqual([report.kept.length, ports.keeperCalls, ports.suiteRuns.length], [1, [], 1]);
  assert.deepEqual(ports.scriptCalls, [`refunds:${firstTarget.clause.id}`, `fixed-surface:${built.surfaceClauseId}`]);
}

void describe('lead fixTargets deadlock and deterministic acceptance', () => {
  void it('fixes two independent bugs in the same contract without deadlocking on sibling targets or unexamined clauses', async (context) => await checkMultiBugSameContractNoDeadlock(context));
  void it('verifies script-settled clauses, fixed-surface, and fixed-suite deterministically without waking LLM keepers', async (context) => await checkDeterministicAcceptanceSkipsLlmKeepers(context));
});
