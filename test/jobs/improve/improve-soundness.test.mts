/** Focused soundness and concurrency tests for `improve`, live keeper registry, meter isolation, and `checks/lib/` preservation. */

import { strict as assert } from 'node:assert';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { describe, it, type TestContext } from 'node:test';
import { Effect, Option } from 'effect';
import { createLimiter } from 'tenet/agent';
import { openMeter, runContractExams, runWeakestImprovement } from 'tenet/jobs';
import { createKeeperRegistry } from 'tenet/keeper';
import type { AgentOutcome, Clause, Contract, Decision, Isolated, ProposedCheck, Request, Settings } from 'tenet/protocol';
import { makeProject } from '../../sandbox/index.mts';
import { openTestPorts } from '../support/index.mts';

const IMPROVE_SETTINGS: Settings = {
  budget_usd: 25,
  models: { examiner: 'examiner-model', keeper: 'keeper-model', lead: 'lead-model' },
  private: false,
};

const PARALLEL_PIECES = 2;
const LARGE_COST_USD = 1.25;
const SMALL_COST_USD = 0.1;

function ignoreEmit(): void {
  // No-op emit for registry unit test.
}

type BuildDemoContractInput = Readonly<{
  clauses: readonly Clause[];
  name?: string;
  receipt?: Contract['receipt'];
}>;

function buildDemoContract({ clauses, name = 'demo', receipt = null }: BuildDemoContractInput): Contract {
  return {
    clauses,
    description: 'demo',
    dir: `.contracts/${name}`,
    document: '',
    governed: ['src/app.ts'],
    governs: ['src/**'],
    kind: 'function',
    name,
    notes: '',
    pack: null,
    receipt,
    scope: '',
    title: 'Demo',
  };
}

type CheckClausesInput = Readonly<{ clauses: readonly string[] }>;

function holdAllClauses({ clauses }: CheckClausesInput): readonly Decision[] {
  return clauses.map((clause) => ({ clause, findings: [], state: 'holds', why: 'looks fine' }));
}

async function submitSinglePiece(): Promise<AgentOutcome> {
  return await Promise.resolve({ costUsd: 0, submitted: { not_code: [], pieces: [{ imports: [], kind: 'function', path: 'src/app.ts' }] }, turns: 1 });
}

function buildUnexaminedImproveRequest(root: string): Request<'improve'> {
  const unexamined: Clause = { id: 'unexamined-clause', line: 1, prose: '', sentence: 'Value stays positive.', source: { type: 'stated' } };
  const receipt = { clauses: { 'unexamined-clause': { checks: [], sentence: 's', settled_by: 'none' as const } }, contract: 'demo', schema: 'tenet.receipt/1' as const };
  const contract = buildDemoContract({ clauses: [unexamined], receipt });

  return { contracts: [contract], job: 'improve', payload: { files: ['src/app.ts'], paths: [] }, protocol: 1, root, settings: IMPROVE_SETTINGS, state_dir: `${root}/.tenet` };
}

/** `findLoopCandidates` never emits cacheable `state: 'holds'` for unexamined or failed-exam clauses. */
async function checkImproveNeverEmitsHoldsForUnexaminedClauses(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/app.ts': 'export const ok = 1;\n' } });
  const request = buildUnexaminedImproveRequest(root);
  const opened = openTestPorts({ request, script: { check: holdAllClauses } });
  const models = Option.getOrThrow(opened.ports.models);
  const lead = { emit: opened.ports.emit, model: IMPROVE_SETTINGS.models.lead, runAgent: submitSinglePiece, tools: [opened.ports.lead.read] };

  await runWeakestImprovement({ home: { isPrivate: false, root, stateDirectory: `${root}/.tenet` }, lead, models, ports: opened.ports, request });

  const holdingEvents = opened.events.filter((event) => event.event === 'clause' && event.state === 'holds');

  assert.deepEqual(holdingEvents, []);
}

async function executeEmptySubmit(): Promise<string> {
  return await Promise.resolve('');
}

async function assertParallelMeterIsolation(): Promise<void> {
  const { meter, wrapAgent } = openMeter();
  const fakeSubmit = { description: '', execute: executeEmptySubmit, name: 'submit', parameters: {} };
  const items = [{ costUsd: LARGE_COST_USD, id: 'a' }, { costUsd: SMALL_COST_USD, id: 'b' }] as const;

  const measuring = Effect.forEach(
    items,
    ({ costUsd, id }) =>
      Effect.promise(async () => {
        const spend = wrapAgent(async () => await Promise.resolve({ costUsd, submitted: {}, turns: 1 }));

        async function runScoped(scope: Readonly<{ readSpentUsd: () => number }>): Promise<number> {
          await spend({ conversation: id, fork: true, instructions: '', job: 'm', message: '', model: 'm', role: 'keeper', submit: fakeSubmit, tools: [] });

          return scope.readSpentUsd();
        }

        return await meter.measure({ run: runScoped });
      }),
    { concurrency: PARALLEL_PIECES },
  );

  const measured = await Effect.runPromise(measuring);
  const values = measured.map((item) => item.value);

  assert.deepEqual(values, [LARGE_COST_USD, SMALL_COST_USD]);
}

async function closeFakeTree(): Promise<void> {
  await Promise.resolve();
}

async function openFakeTree(): Promise<Readonly<{ close: () => Promise<void>; root: string }>> {
  return await Promise.resolve({ close: closeFakeTree, root: '/tmp' });
}

async function runNoopAgent(): Promise<AgentOutcome> {
  return await Promise.resolve({ costUsd: 0, submitted: {}, turns: 1 });
}

async function runNoopIsolated(): Promise<Isolated> {
  return await Promise.resolve({ ended: 'exit', exit: 0, ms: 1, output: '', truncated: false });
}

function createFakeRegistry(): ReturnType<typeof createKeeperRegistry> {
  const limiter = createLimiter({ maxJobs: 4 });

  return createKeeperRegistry({
    emit: ignoreEmit,
    limiter,
    model: 'k',
    openTree: openFakeTree,
    root: '/tmp',
    runAgent: runNoopAgent,
    runIsolated: runNoopIsolated,
    stateDirectory: '/tmp/.tenet',
  });
}

/** `createKeeperRegistry` preserves unaffected keepers while updating only the saved contract's keeper, and `openMeter` isolates sibling scopes. */
async function checkKeeperRegistryPreservationAndMeterIsolation(): Promise<void> {
  const contractA = buildDemoContract({ clauses: [{ id: 'a-1', line: 1, prose: '', sentence: 'A holds.', source: { type: 'stated' } }], name: 'demo' });
  const contractB = buildDemoContract({ clauses: [{ id: 'b-1', line: 1, prose: '', sentence: 'B holds.', source: { type: 'stated' } }], name: 'beta' });
  const registry = createFakeRegistry();
  const firstMap = registry.sync({ contracts: [contractA, contractB] });
  const keeperA = firstMap.get('demo');
  const secondMap = registry.sync({ contracts: [contractA, { ...contractB, description: 'updated beta' }] });
  const keeperAfterSync = secondMap.get('demo');

  assert.equal(secondMap, firstMap);
  assert.equal(keeperAfterSync, keeperA);
  await assertParallelMeterIsolation();
}

type BuildLibRoundCheckWriterInput = Readonly<{ checksDir: string; libFile: string }>;

function buildLibRoundCheckWriter({ checksDir, libFile }: BuildLibRoundCheckWriterInput): () => Promise<readonly ProposedCheck[]> {
  let sharpenRound = 0;

  return async () => {
    sharpenRound += 1;

    await mkdir(`${checksDir}/lib`, { recursive: true });

    if (sharpenRound === 1) {
      await writeFile(libFile, 'check_ok() { grep -q "ok = [12]" src/app.ts; }\n');
      await writeFile(`${checksDir}/first.sh`, '. "$(dirname "$0")/lib/shared.sh"\nexit 0\n');

      return [{ clause: 'keep-lib', files: ['checks/first.sh', 'checks/lib/shared.sh'], run: ['/bin/sh', '{assets}/checks/first.sh'] }];
    }

    await writeFile(`${checksDir}/second.sh`, '. "$(dirname "$0")/lib/shared.sh"\ncheck_ok\n');

    return [{ clause: 'keep-lib', files: ['checks/second.sh'], run: ['/bin/sh', '{assets}/checks/second.sh'] }];
  };
}

const LIB_ROUND_CASES = {
  cases: [
    { edits: [], expected: 'holds', kind: 'good', name: 'g', why: 'ok' },
    { edits: [{ find: 'ok = 1', path: 'src/app.ts', replace: 'ok = 0' }], expected: 'violated', kind: 'bug', name: 'b', why: 'bug' },
    { edits: [{ find: 'ok = 1', path: 'src/app.ts', replace: 'ok = 2' }], expected: 'holds', kind: 'rewrite', name: 'r', why: 'rewrite' },
  ],
  clause: 'keep-lib',
  schema: 'tenet.cases/1',
} as const;

function buildLibExamineRequest(root: string): Readonly<{ contract: Contract; request: Request<'examine'> }> {
  const contract = buildDemoContract({ clauses: [{ id: 'keep-lib', line: 1, prose: '', sentence: 'App stays valid.', source: { type: 'stated' } }] });
  const request: Request<'examine'> = { contracts: [contract], job: 'examine', payload: { clauses: { demo: ['keep-lib'] }, sharpen: true }, protocol: 1, root, settings: IMPROVE_SETTINGS, state_dir: `${root}/.tenet` };

  return { contract, request };
}

/** `runScriptRounds` preserves `checks/lib/**` helpers between sharpen rounds so `removeUnneededChecks` never deletes them. */
async function checkSharpenRoundsPreserveChecksLib(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/app.ts': 'export const ok = 1;\n' } });
  const { contract, request } = buildLibExamineRequest(root);
  const checksDir = `${root}/.contracts/demo/assets/checks`;
  const libFile = `${checksDir}/lib/shared.sh`;
  const listChecks = buildLibRoundCheckWriter({ checksDir, libFile });
  const opened = openTestPorts({ request, script: { cases: LIB_ROUND_CASES, listChecks } });

  await runContractExams({ feedback: [], listedFirst: [], ports: opened.ports, selected: [{ contract, ids: ['keep-lib'] }], shouldSharpen: true });
  await access(libFile);

  const receipt = opened.events.find((event) => event.event === 'receipt');

  assert.equal(receipt?.entry.settled_by, 'script');
}

void describe('improve soundness, keeper registry, and checks/lib preservation', () => {
  void it('never emits cacheable holds verdicts for unexamined clauses in improve', async (context) => await checkImproveNeverEmitsHoldsForUnexaminedClauses(context));
  void it('preserves unaffected keepers in live registry and isolates parallel meter scopes', async () => await checkKeeperRegistryPreservationAndMeterIsolation());
  void it('preserves checks/lib helpers across sharpen rounds', async (context) => await checkSharpenRoundsPreserveChecksLib(context));
});
