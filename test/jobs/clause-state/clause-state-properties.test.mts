/** Property tests over the clause-state decision matrix: `observed`, `check_error`, and unverified caching invariants. */

import { strict as assert } from 'node:assert';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { describe, it, type TestContext } from 'node:test';
import { Result } from 'effect';
import { settle } from 'tenet/cases';
import { openEngineWithRunner } from 'tenet/engine';
import { decideContracts } from 'tenet/jobs';
import type { CheckEntry, CheckRun, Clause, Contract, Decision, Event, Request, SecondReading, Settings, Source } from 'tenet/protocol';
import { makeProject } from '../../sandbox/index.mts';
import { openTestPorts } from '../support/index.mts';

const SETTINGS: Settings = {
  budget_usd: 10,
  models: { examiner: 'e', keeper: 'k', lead: 'l' },
  private: false,
};

const EXIT_ERROR = 2;

const MATRIX_SPECS: readonly (readonly [string, number, Source])[] = [
  ['clause-observed-0', 1, { type: 'observed' }],
  ['clause-derived-1', 2, { from: 'spec', type: 'derived' }],
  ['clause-stated-2', 3, { type: 'stated' }],
  ['clause-pack-3', 4, { type: 'pack' }],
];

function ignoreSink(): void {
  // No-op sink for engine check test.
}

function buildReceiptChecks(settledBy: 'none' | 'reading' | 'script'): readonly CheckEntry[] {
  if (settledBy === 'script') {
    return [{ files: {}, run: ['sh', '-c', 'exit 0'] }];
  }

  return [];
}

type BuildMatrixContractInput = Readonly<{ clauses: readonly Clause[]; settledBy: 'none' | 'reading' | 'script' }>;

function buildMatrixContract({ clauses, settledBy }: BuildMatrixContractInput): Contract {
  const entries = clauses.map((clause) => [
    clause.id,
    { checks: buildReceiptChecks(settledBy), sentence: clause.sentence, settled_by: settledBy },
  ] as const);

  // ast-grep-ignore: object-from-entries-typescript -- Receipt clauses are plain records on the wire.
  const receipt = { clauses: Object.fromEntries(entries), contract: 'demo', schema: 'tenet.receipt/1' as const };

  return {
    clauses,
    description: 'demo',
    dir: '.contracts/demo',
    document: '',
    governed: ['src/app.ts'],
    governs: ['src/**'],
    kind: 'function',
    name: 'demo',
    notes: '',
    pack: null,
    receipt,
    scope: '',
    title: 'Demo',
  };
}

function buildMatrixClauses(): readonly Clause[] {
  return MATRIX_SPECS.map(([id, line, source]) => ({ id, line, prose: '', sentence: `Rule ${String(line)}.`, source }));
}

function readExitForResult(result: CheckRun['result']): number {
  if (result === 'holds') {
    return 0;
  }

  if (result === 'violated') {
    return 1;
  }

  return EXIT_ERROR;
}

type RunScriptMatrixInput = Readonly<{
  keeperState: Decision['state'];
  result: CheckRun['result'];
  root: string;
}>;

type BuildCheckRequestInput = Readonly<{ contract: Contract; ids: readonly string[]; root: string }>;

function buildCheckRequest({ contract, ids, root }: BuildCheckRequestInput): Request<'check'> {
  return {
    contracts: [contract],
    job: 'check',
    payload: { base: null, changed: [], clauses: { [contract.name]: ids } },
    protocol: 1,
    root,
    settings: SETTINGS,
    state_dir: `${root}/.tenet`,
  };
}

function buildUniformCheck(state: Decision['state']): (input: Readonly<{ clauses: readonly string[] }>) => readonly Decision[] {
  return ({ clauses }) => clauses.map((clause) => ({ clause, findings: [], state, why: `keeper said ${state}` }));
}

type RunMockChecksInput = Readonly<{ clauses: readonly string[] }>;

async function runScriptMatrix({ keeperState, result, root }: RunScriptMatrixInput): Promise<readonly Extract<Event, { event: 'clause' }>[]> {
  const clauses = buildMatrixClauses();
  const ids = clauses.map((clause) => clause.id);
  const contract = buildMatrixContract({ clauses, settledBy: 'script' });
  const request = buildCheckRequest({ contract, ids, root });
  const check = buildUniformCheck(keeperState);
  const opened = openTestPorts({ request, script: { check } });

  async function runChecks({ clauses: runIds }: RunMockChecksInput): Promise<readonly CheckRun[]> {
    const exit = readExitForResult(result);
    const runs = runIds.map((clause) => ({ clause, exit, findings: [], ms: 1, output: 'out', result, run: ['sh', '-c', 'check'] }));

    return await Promise.resolve(runs);
  }

  const ports = { ...opened.ports, runChecks };

  await decideContracts({ ports, selected: [{ contract, ids }] });

  return opened.events.flatMap((event) => {
    if (event.event === 'clause') {
      return [event];
    }

    return [];
  });
}

type AssertMatrixInput = Readonly<{
  events: readonly Extract<Event, { event: 'clause' }>[];
  keeperState: Decision['state'];
  result: CheckRun['result'];
}>;

function assertScriptMatrixInvariants({ events, keeperState, result }: AssertMatrixInput): void {
  const isCheckError = result === 'error' || (result === 'violated' && keeperState !== 'violated');

  for (const event of events) {
    if (event.clause.startsWith('clause-observed-')) {
      assert.notEqual(event.state, 'violated');
    }

    if (isCheckError) {
      assert.notEqual(event.state, 'holds');
      assert.equal(event.state, 'unverified');
    }
  }
}

/** Property: across all script-check and keeper-explanation combinations, `observed` never becomes `violated` and `check_error` never becomes `holds`. */
async function checkScriptDecisionMatrixProperties(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/app.ts': 'export const ok = 1;\n' } });
  const results: readonly CheckRun['result'][] = ['holds', 'violated', 'error'];
  const keeperStates: readonly Decision['state'][] = ['holds', 'violated', 'unverified'];

  for (const result of results) {
    for (const keeperState of keeperStates) {
      // oxlint-disable-next-line no-await-in-loop -- Exhaustive 3x3 matrix over clause-state outcomes.
      const events = await runScriptMatrix({ keeperState, result, root });

      assertScriptMatrixInvariants({ events, keeperState, result });
    }
  }
}

type RunReadingMatrixInput = Readonly<{ contract: Contract; ids: readonly string[]; root: string; verdict: SecondReading['verdict'] }>;

async function runReadingMatrixForVerdict({ contract, ids, root, verdict }: RunReadingMatrixInput): Promise<void> {
  const request = buildCheckRequest({ contract, ids, root });
  const check = buildUniformCheck('violated');
  const opened = openTestPorts({ request, script: { check, second: { verdict, why: `second said ${verdict}` } } });

  await decideContracts({ ports: opened.ports, selected: [{ contract, ids }] });

  const observed = opened.events.find((event) => event.event === 'clause' && event.clause.startsWith('clause-observed-'));

  assert.equal(observed?.event, 'clause');
  assert.notEqual(observed.state, 'violated');
}

async function readOptionalFile(path: string): Promise<string> {
  async function readText(): Promise<string> {
    return await readFile(path, 'utf-8');
  }

  const settled = await settle({ run: readText });

  return Result.getOrElse(settled, () => '');
}

type FakeRunnerInput = Readonly<{ emit: (event: Event) => void }>;

async function emitUnverifiedResult({ emit }: FakeRunnerInput): Promise<void> {
  emit({ by: 'none', clause: 'value-stays-positive', contract: 'demo', cost_usd: 0, event: 'clause', findings: [], reason: 'check_error', state: 'unverified' });
  emit({ cost_usd: 0, event: 'done', ok: true, requests: 0 });
  await Promise.resolve();
}

async function assertUnverifiedNeverCaches(root: string): Promise<void> {
  const doc = '---\nname: demo\ndescription: demo\ngoverns:\n  - src/**\nkind: function\n---\n\n# Demo\n\n## Value stays positive.\n\nStated.\n';

  await mkdir(`${root}/.contracts/demo`, { recursive: true });
  await writeFile(`${root}/.contracts/demo/CONTRACT.md`, doc);

  const engine = await openEngineWithRunner({
    environment: { hasModelKey: true, isAttended: false, models: {}, today: '2026-01-01' },
    isPrivate: false,
    runner: emitUnverifiedResult,
    start: root,
  });

  const controller = new AbortController();

  await engine.check({ includeAll: true, signal: controller.signal, sink: ignoreSink, targets: [] });

  const cached = await readOptionalFile(`${root}/.tenet/verdicts.jsonl`);
  const trimmed = cached.trim();

  assert.equal(trimmed, '');
}

/** Property: across all reading and second-reader combinations, `observed` never becomes `violated` and `unverified` never caches in `verdicts.jsonl`. */
async function checkReadingMatrixAndUnverifiedNeverCaches(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/app.ts': 'export const ok = 1;\n' } });
  const clauses = buildMatrixClauses();
  const ids = clauses.map((clause) => clause.id);
  const contract = buildMatrixContract({ clauses, settledBy: 'reading' });
  const verdicts: readonly SecondReading['verdict'][] = ['bug', 'intended', 'unclear'];

  for (const verdict of verdicts) {
    // oxlint-disable-next-line no-await-in-loop -- Exhaustive matrix over 3 second-reader verdicts.
    await runReadingMatrixForVerdict({ contract, ids, root, verdict });
  }

  await assertUnverifiedNeverCaches(root);
}

void describe('clause-state decision matrix properties', () => {
  void it('never marks observed violated and never marks check_error holds across script decision matrix', async (context) => await checkScriptDecisionMatrixProperties(context));
  void it('never marks observed violated in readings and never caches unverified verdicts', async (context) => await checkReadingMatrixAndUnverifiedNeverCaches(context));
});
