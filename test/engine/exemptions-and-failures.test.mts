/** Tests for pack exemptions, malformed `tenet.toml`/`CONTRACT.md`, cancellation, and worker/sandbox failures. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Data, Option } from 'effect';
import { deriveClauseId } from 'tenet/contracts';
import type { Event } from 'tenet/protocol';
import { exitCode } from 'tenet/report';
import { makeProject } from '../sandbox/index.mts';
import {
  buildContractFiles,
  createFakeRunner,
  createProgressRecorder,
  openTestEngine,
  readProjectFile,
  runTestCheck,
} from './support/index.mts';

class RunnerBoomError extends Data.TaggedError('RunnerBoomError')<{ readonly message: string }> {}
const PACK_SENTENCE = 'Pack rule holds on governed files.';
const PACK_CLAUSE = deriveClauseId({ sentence: PACK_SENTENCE });

const EXEMPT_TOML = `[[pack.exempt]]
path = "src/gen/**"
reason = "generated"

[[pack.exempt]]
path = "src/legacy.ts"
contract = "style"
reason = "legacy"
`;

function buildKeptCreateEvent(): Event {
  return {
    change: {
      create: {
        clauses: [],
        description: 'Saved before cancel.',
        dir: '.contracts/kept',
        governs: ['src/**'],
        name: 'kept',
        title: 'Kept',
      },
    },
    event: 'contract',
    name: 'kept',
  };
}

async function checkPackExemptionsExcludeFilesFromCheckSelection(context: TestContext): Promise<void> {
  const styleFiles = buildContractFiles({
    clauses: [{ checkPath: 'checks/st.sh', exam: { settledBy: 'script' }, sentence: PACK_SENTENCE, source: { type: 'pack' } }],
    governs: 'src/**',
    name: 'style',
    pack: 'demo@1',
  });

  const secFiles = buildContractFiles({
    clauses: [{ checkPath: 'checks/s.sh', exam: { settledBy: 'script' }, sentence: PACK_SENTENCE, source: { type: 'pack' } }],
    governs: 'src/**',
    name: 'sec',
    pack: 'demo@1',
  });

  const root = await makeProject({
    context,
    files: { ...secFiles, ...styleFiles, 'src/gen/a.ts': 'export const a = 1;\n', 'src/legacy.ts': 'export const old = 1;\n', 'tenet.toml': EXEMPT_TOML },
  });

  const events: readonly Event[] = [
    { by: 'script', clause: PACK_CLAUSE, contract: 'sec', cost_usd: 0, event: 'clause', findings: [], state: 'holds' },
    { cost_usd: 0, event: 'done', ok: true, requests: 0 },
  ];

  const gen = await runTestCheck({ events, root, targets: ['src/gen/a.ts'] });
  const legacy = await runTestCheck({ events, root, targets: ['src/legacy.ts'] });
  const legacyNames = legacy.report.contracts.map((contract) => contract.name);

  assert.deepEqual([gen.report.contracts.length, legacyNames], [0, ['sec']]);
}

async function checkMalformedTenetTomlOpensAsBrokenWithoutThrowing(context: TestContext): Promise<void> {
  const root = await makeProject({
    context,
    files: { 'src/app.ts': 'export const a = 1;\n', 'tenet.toml': 'budget = [unclosed\n' },
  });

  const engine = await openTestEngine({ start: root });
  const homeReport = await engine.runHome();
  const checked = await runTestCheck({ includeAll: true, root });
  const scanned = await runTestCheck({ mode: 'scan', root });
  const homeExit = exitCode({ report: homeReport });

  assert.deepEqual(
    [homeReport.failure?.code, homeExit, checked.report.failure?.code, scanned.report.failure?.code],
    ['document', 3, 'document', 'document'],
  );
}

async function checkMalformedContractReportsDocumentFailureWhileSiblingRuns(context: TestContext): Promise<void> {
  const goodFiles = buildContractFiles({
    clauses: [{ checkPath: 'checks/g.sh', exam: { settledBy: 'script' }, sentence: PACK_SENTENCE }],
    governs: 'src/**',
    name: 'good',
  });

  const root = await makeProject({
    context,
    files: { ...goodFiles, '.contracts/bad/CONTRACT.md': 'not valid frontmatter at all\n', 'src/app.ts': 'export const ok = true;\n' },
  });

  const { report } = await runTestCheck({
    events: [
      { by: 'script', clause: PACK_CLAUSE, contract: 'good', cost_usd: 0, event: 'clause', findings: [], state: 'holds' },
      { cost_usd: 0, event: 'done', ok: true, requests: 0 },
    ],
    includeAll: true,
    root,
  });

  assert.deepEqual([report.failure?.code, report.contracts[0]?.name, report.contracts[0]?.clauses[0]?.state], ['document', 'good', 'holds']);
}

type EmitInput = Readonly<{ emit: (event: Event) => void }>;

function emitCancelledScan({ emit }: EmitInput): void {
  const createdEvent = buildKeptCreateEvent();

  emit(createdEvent);
  emit({ event: 'progress', text: 'wrote first contract' });
  emit({ cost_usd: 0.01, error: { code: 'cancelled', message: 'cancelled' }, event: 'done', ok: false, requests: 1 });
}

function createAbortingProgress(): Readonly<{ progress: ReturnType<typeof createProgressRecorder>; signal: AbortSignal }> {
  const controller = new AbortController();

  function abortOnProgress(): void {
    controller.abort();
  }

  const progress = createProgressRecorder({ onUpdate: abortOnProgress });

  return { progress, signal: controller.signal };
}

async function checkCancellationKeepsFinishedWork(context: TestContext): Promise<void> {
  const root = await makeProject({
    context,
    files: { 'src/app.ts': 'export const ok = true;\n', 'tenet.toml': '[pack]\nuse = []\n' },
  });

  const { progress, signal } = createAbortingProgress();
  const cancelFake = createFakeRunner({ handler: emitCancelledScan });
  const cancelEngine = await openTestEngine({ runner: cancelFake.runner, start: root });
  const report = await cancelEngine.scan({ includeAll: false, paths: [], signal, sink: progress.sink });
  const savedDoc = await readProjectFile({ path: '.contracts/kept/CONTRACT.md', root });
  const hasSaved = Option.isSome(savedDoc);
  const hasCancelNotice = report.notices.some((notice) => notice.includes('The command was cancelled.'));

  assert.deepEqual([hasSaved, report.failure, hasCancelNotice], [true, undefined, true]);
}

function throwRunnerBoom(): never {
  throw new RunnerBoomError({ message: 'runner boom' });
}

async function checkRunnerCrashMapsToWorkerBrokenExit3(context: TestContext): Promise<void> {
  const root = await makeProject({
    context,
    files: { 'src/app.ts': 'export const ok = true;\n', 'tenet.toml': '[pack]\nuse = []\n' },
  });

  const { report } = await runTestCheck({ handler: throwRunnerBoom, mode: 'scan', root });
  const code = exitCode({ report });

  assert.deepEqual([report.failure?.code, code], ['worker_broken', 3]);
}

void describe('engine exemptions, broken documents, cancellation, and runner failures', () => {
  void it('honors global and per-contract [[pack.exempt]] during tenet check', async (context) =>
    await checkPackExemptionsExcludeFilesFromCheckSelection(context));
  void it('opens malformed tenet.toml as Broken and returns code document without throwing', async (context) =>
    await checkMalformedTenetTomlOpensAsBrokenWithoutThrowing(context));
  void it('reports malformed CONTRACT.md as code document while still checking valid sibling contracts', async (context) =>
    await checkMalformedContractReportsDocumentFailureWhileSiblingRuns(context));
  void it('keeps finished work on cancellation without a failure', async (context) =>
    await checkCancellationKeepsFinishedWork(context));
  void it('maps runner crashes to worker_broken exit 3', async (context) =>
    await checkRunnerCrashMapsToWorkerBrokenExit3(context));
});
