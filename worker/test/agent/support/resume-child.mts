/**
 * A child process for the resume test: it runs one live job against the fake provider at `argv[2]`, with state in
 * `argv[3]`. With a marker path in `argv[4]`, the read tool writes it and never returns, so the parent can kill the
 * process in the middle of the job. Otherwise it writes the outcome and the dollars it spent to `argv[5]`.
 */
import { writeFile } from 'node:fs/promises';
import { Effect, Option } from 'effect';
import { createAgentRuntime } from '../../../agent/index.mts';
import type { Tool } from '../../../protocol/index.mts';
import { buildJob } from './build-job.mts';

/** Long enough that only the parent's SIGKILL ends the wait. */
const HANG = '1 hour';

const [baseUrl = '', stateDirectory = '', marker = '', reportFile = ''] = process.argv.slice(2);

async function readFile(): Promise<string> {
  if (marker !== '') {
    const hang = Effect.sleep(HANG);

    await writeFile(marker, 'reading', 'utf-8');
    // A pending timer keeps the process alive until the parent kills it.
    await Effect.runPromise(hang);
  }

  return 'content of the file';
}

const READ_TOOL = {
  description: 'Read a file.',
  execute: readFile,
  name: 'read',
  parameters: { additionalProperties: false, properties: { path: { type: 'string' } }, required: ['path'], type: 'object' },
} as const satisfies Tool;

function ignoreCost(): void {
  // The parent reads the spend from the report.
}

async function runChild(): Promise<void> {
  const key = Option.some('test-key');
  const none = Option.none();
  const runtime = createAgentRuntime({ baseUrl, budgetUsd: 3, key, onCost: ignoreCost, record: none, replay: none, run: 'run-resume', stateDirectory });
  const job = buildJob({ tools: [READ_TOOL] });
  const outcome = await runtime.runAgent(job);

  await runtime.close();

  const requests = runtime.readRequests();
  const spentUsd = runtime.readSpentUsd();
  const report = JSON.stringify({ outcome, requests, spentUsd });

  await writeFile(reportFile, report, 'utf-8');
}

// oxlint-disable-next-line node/no-top-level-await -- The parent test runs this process; nothing imports this module.
await runChild();
