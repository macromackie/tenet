/** A job's sandbox stops every command still running when the job ends, so no command and no view outlives the job. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Effect } from 'effect';
import { openPorts } from '../../jobs/index.mts';
import { buildAskRequest, buildProject } from './support/index.mts';

/** A wall time far beyond any test, so only the job's end can stop the command. */
const LONG_WALL_MS = 600_000;

/** How long the test waits before the job ends, so the command has usually started. */
const END_AFTER_MS = 1_500;

/** The signal of a job that is never cancelled. */
const UNCANCELLED = new AbortController().signal;

/** How long the command may take to end once its job ended. */
const STOP_BOUND_MS = 5_000;

function dropEvent(): void {
  // The test reads no event.
}

/** Input of `runUntilJobEnds`: the test's context. */
type RunUntilJobEndsInput = Readonly<{ context: TestContext }>;

/** Open a job's ports, start a long command in its sandbox, end the job, and time how long the command takes to end. */
async function runUntilJobEnds({ context }: RunUntilJobEndsInput): Promise<Readonly<{ elapsed: number; ended: string }>> {
  const { contract, root } = await buildProject({ clauses: [{ id: 'money' }], context, files: { 'src/value.txt': 'ok\n' } });
  const request = buildAskRequest({ contracts: [contract], payload: { contract: 'money', from: 'agent', question: null }, root });
  const opened = await openPorts({ emit: dropEvent, request, signal: UNCANCELLED });
  const running = opened.ports.runIsolated({ argv: ['sleep', '611'], cwd: '', limits: { wallMs: LONG_WALL_MS }, root });

  const pause = Effect.sleep(END_AFTER_MS);

  await Effect.runPromise(pause);

  const ended = performance.now();

  await opened.close();

  const result = await running;

  return { elapsed: performance.now() - ended, ended: result.ended };
}

async function checkJobThatEndsAsAfter(context: TestContext): Promise<void> {
  const { elapsed, ended } = await runUntilJobEnds({ context });

  const message = `the command took ${String(elapsed)} ms to end after its job`;

  assert.equal(ended, 'timeout');
  assert.ok(elapsed < STOP_BOUND_MS, message);
}

void describe('job sandbox', () => {
  // Clause (sandbox): A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('a job that ends, as after a failure, stops the commands it still runs at once', async (context) => await checkJobThatEndsAsAfter(context));
});
