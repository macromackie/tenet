/** The real worker, started as the CLI starts it, on a real project: `check` and `examine` end to end with no model. */
import { strict as assert } from 'node:assert';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { type Cause, Effect, Option } from 'effect';
import type { Request } from '../../protocol/index.mts';
import { buildCheckRequest, buildExamineRequest, buildProject, type BuiltProject } from '../jobs/index.mts';
import { type CheckedRun, readDone } from './read-done.mts';
import { runWorkerProcess } from './run-worker-process.mts';

/**
 * How long a cancelled job may take to end once its input closes: well under the check's own sleep and the
 * dispatcher's grace period. Worker startup is not counted, so load on the machine does not decide the result.
 */
const PROMPT_MS = 4_000;

const VALUE_CHECK = { body: 'grep -q ok src/value.txt || { echo "value is not ok"; exit 1; }\n', name: 'value.sh' };

/** Input of `runRequest`. `env` is set on top of this process's environment. */
type RunRequestInput = { readonly env?: Readonly<Record<string, string>>; readonly request: Request };

/** Runs the worker on one request and returns its events, after checking the stream ends with one `done`. */
async function runRequest({ env = {}, request }: RunRequestInput): Promise<CheckedRun> {
  const line = JSON.stringify(request);
  const run = await runWorkerProcess({ close: 'at-exit', env, input: `${line}\n`, shouldSwap: false });

  return readDone({ run });
}

/** Input of `makeProject`. */
type MakeProjectInput = { readonly context: TestContext; readonly value: string };

/** A project with one clause settled by a real check script, one settled by reading, and its value file. */
async function makeProject({ context, value }: MakeProjectInput): Promise<BuiltProject> {
  const clauses = [{ checks: [VALUE_CHECK], id: 'value-is-ok' }, { id: 'read-me', settledBy: 'reading' as const }];

  return await buildProject({ clauses, context, files: { 'src/value.txt': `${value}\n` } });
}

/** Input of `buildCheckAll`. */
type BuildCheckAllInput = BuiltProject;

/** A `check` request for every clause of the project's contract. */
function buildCheckAll({ contract, root }: BuildCheckAllInput): Request<'check'> {
  return buildCheckRequest({ contracts: [contract], payload: { base: null, changed: [], clauses: { money: ['value-is-ok', 'read-me'] } }, root });
}

async function checkCheckJobOnPassingProject(context: TestContext): Promise<void> {
  const project = await makeProject({ context, value: 'ok' });
  const request = buildCheckAll(project);
  const { done, events } = await runRequest({ request });

  assert.deepEqual(events, [
    { by: 'script', clause: 'value-is-ok', contract: 'money', cost_usd: 0, event: 'clause', findings: [], state: 'holds' },
    { by: 'none', clause: 'read-me', contract: 'money', cost_usd: 0, event: 'clause', findings: [], reason: 'no_model', state: 'unverified' },
    done,
  ]);
  assert.deepEqual(done, { cost_usd: 0, event: 'done', ok: true, requests: 0 });
}

async function checkCheckJobOnFailingProject(context: TestContext): Promise<void> {
  const project = await makeProject({ context, value: 'bad' });
  const request = buildCheckAll(project);
  const { done, events } = await runRequest({ request });
  const [first] = events;

  assert.ok(first?.event === 'clause');
  assert.equal(first.state, 'violated');
  assert.equal(first.by, 'script');
  assert.equal(first.check?.exit, 1);
  assert.equal(first.check.output, 'value is not ok\n');
  assert.equal(done.ok, true);
}

async function checkMachineThatCannotIsolateCommand(context: TestContext): Promise<void> {
  const project = await makeProject({ context, value: 'ok' });
  const request = buildCheckAll(project);
  const { done, events } = await runRequest({ env: { TENET_SANDBOX: 'container', TENET_SANDBOX_IMAGE: '' }, request });

  assert.equal(events.length, 1);
  assert.equal(done.error?.code, 'sandbox_unavailable');
  assert.equal(done.requests, 0);
}

async function checkExamineJobWithoutModelRuns(context: TestContext): Promise<void> {
  const { contract, root } = await makeProject({ context, value: 'ok' });
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { money: ['value-is-ok'] }, sharpen: true }, root });
  const { done, events } = await runRequest({ request });
  const receipt = events.find((event) => event.event === 'receipt');

  assert.ok(receipt?.event === 'receipt');

  const results = receipt.entry.exam?.results.map((result) => [result.case, result.got]);

  assert.equal(receipt.entry.settled_by, 'script');
  assert.deepEqual(results, [
    ['as-is', ['holds', 'holds', 'holds']],
    ['bad-value', ['violated', 'violated', 'violated']],
    ['padded', ['holds', 'holds', 'holds']],
  ]);
  assert.equal(done.ok, true);
}

/** The argument of the slow check's `sleep`, unique to this test so the probe finds only its process. */
const SLOW_SECONDS = '60.4242';

/** How many command lines the probe reads at once. */
const PROBE_CONCURRENCY = 16;

/** How often the probe looks for the slow check's process. */
const PROBE_MS = 50;

/** The failures of reading a process file whose entry is gone or is not a process folder. */
const NOT_PROCESS_CODES: ReadonlySet<unknown> = new Set(['ENOENT', 'ENOTDIR', 'ESRCH']);

/** Input of `isNotProcess`. */
type IsNotProcessInput = { readonly error: Cause.UnknownError };

/** Whether reading a process file failed because the entry is not a live process folder. */
function isNotProcess({ error }: IsNotProcessInput): boolean {
  const { cause } = error;

  return cause instanceof Error && 'code' in cause && NOT_PROCESS_CODES.has(cause.code);
}

/** Input of `readCommand`. */
type ReadCommandInput = { readonly pid: string };

/** The command line of a process, empty when it is gone or is not a process folder. */
function readCommand({ pid }: ReadCommandInput): Effect.Effect<string, Cause.UnknownError> {
  const path = join('/proc', pid, 'cmdline');
  const reading = Effect.tryPromise(async () => await readFile(path, 'utf-8'));

  return Effect.catchIf(reading, (error) => isNotProcess({ error }), () => Effect.succeed(''));
}

/** Resolves once a process runs `sleep SLOW_SECONDS`, so standard input closes while the check really runs. */
async function waitForSlowCheck(): Promise<void> {
  const pids = await readdir('/proc');
  const reading = Effect.forEach(pids, (pid) => readCommand({ pid }), { concurrency: PROBE_CONCURRENCY });
  const commands = await Effect.runPromise(reading);

  if (commands.includes(`sleep\0${SLOW_SECONDS}\0`)) {
    return;
  }

  const pause = Effect.sleep(PROBE_MS);

  await Effect.runPromise(pause);
  await waitForSlowCheck();
}

async function checkClosingStandardInputStopsCheck(context: TestContext): Promise<void> {
  const clauses = [{ checks: [{ body: `sleep ${SLOW_SECONDS}\n`, name: 'slow.sh' }], id: 'slow' }];
  const { contract, root } = await buildProject({ clauses, context, files: {} });
  const request = buildCheckRequest({ contracts: [contract], payload: { base: null, changed: [], clauses: { money: ['slow'] } }, root });
  const line = JSON.stringify(request);
  const run = await runWorkerProcess({ close: 'when-ready', input: `${line}\n`, shouldSwap: false, waitUntilReady: waitForSlowCheck });
  const { done } = readDone({ run });
  const stopMs = Option.getOrElse(run.stopMs, () => Number.POSITIVE_INFINITY);
  const took = String(stopMs);

  assert.equal(done.error?.code, 'cancelled');
  assert.ok(stopMs < PROMPT_MS, `the worker took ${took} ms to stop after its input closed`);
}

void describe('check process', () => {
  // Clause clause-state/a-clause-settled-by-script-holds-when-all-its-checks-pass-and-no
  // Clause clause-state/without-a-model-key-a-clause-that-needs-reading-is-unverified-and
  void it('a check job on a passing project holds by script, and the reading clause is no_model', async (context) => await checkCheckJobOnPassingProject(context));
  // Clause clause-state/a-failing-check-makes-its-clause-violated-unless-its-keeper
  void it('a check job on a failing project reports the clause violated by script with its failed check', async (context) => await checkCheckJobOnFailingProject(context));
  // Clause sandbox/the-sandbox-is-tested-once-before-any-model-request-is-made
  void it('a machine that cannot isolate a command ends the job with sandbox_unavailable before anything else', async (context) => await checkMachineThatCannotIsolateCommand(context));
  // Clause gate/a-clause-is-settled-by-script-only-when-its-listed-checks-alone-give
  // Clause gate/a-script-or-a-reading-is-examined-three-times-on-every-case-and
  void it('an examine job without a model runs the gate on the shipped cases and listed checks', async (context) => await checkExamineJobWithoutModelRuns(context));
  // Clause worker-protocol/the-cli-starts-one-worker-process-for-each-job-and-writes-one
  void it('closing standard input stops a check job promptly, even while a check runs', async (context) => await checkClosingStandardInputStopsCheck(context));
});
