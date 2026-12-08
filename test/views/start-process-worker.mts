import { type ChildProcess, spawn } from 'node:child_process';
import { execPath } from 'node:process';

const CASES_URL = new URL('../../src/cases/index.mts', import.meta.url).href;
const PROCESS_URL = new URL('../../src/sandbox/process/index.mts', import.meta.url).href;

/**
 * A worker that runs one host command through the sandbox's process runner, on a view of the view tracker, the way a
 * sandboxed run records its command, and waits for it. The command gets no sandbox, so nothing ends it when the worker
 * ends but the worker itself. The command comes in the environment, so the worker's own command line does not name it.
 */
const WORKER = [
  'const [, cases, runner] = process.argv;',
  "const { join } = await import('node:path');",
  'const { createViewTracker } = await import(cases);',
  'const { runProcess } = await import(runner);',
  'const { commandArguments, file } = JSON.parse(process.env.TENET_TEST_COMMAND);',
  'const tracker = createViewTracker();',
  'const view = await tracker.makeDirectory();',
  "const command = { commandArguments, env: { PATH: '/usr/bin:/bin' }, file, hasStatusFd: false };",
  'const onStart = (halt) => { tracker.setHalt({ directory: view.directory, halt }); };',
  "const outputFile = join(view.directory, 'output.log');",
  'await runProcess({ command, onStart, outputFile, signal: new AbortController().signal, wallMs: 900_000 });',
  'await view.dispose();',
].join('\n');

/** Input of `startProcessWorker`: the program the worker runs and its arguments. */
export type StartProcessWorkerInput = Readonly<{ commandArguments: readonly string[]; file: string }>;

/** Start a worker process that runs one host command through the process runner and waits for it to end. */
export function startProcessWorker({ commandArguments, file }: StartProcessWorkerInput): ChildProcess {
  const workerArguments = ['--input-type=module', '--eval', WORKER, CASES_URL, PROCESS_URL];
  const command = JSON.stringify({ commandArguments, file });

  return spawn(execPath, workerArguments, { env: { TENET_TEST_COMMAND: command }, stdio: 'ignore' });
}
