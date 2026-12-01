import { type ChildProcess, spawn } from 'node:child_process';
import { env, execPath } from 'node:process';

const SANDBOX_URL = new URL('../../sandbox/index.mts', import.meta.url).href;

/** A worker that runs `sleep` for the given seconds in the sandbox on a view of the given kind, and waits for it. */
const WORKER = [
  'const [, sandbox, root, kind, seconds] = process.argv;',
  'const { createRunIsolated } = await import(sandbox);',
  "const runIsolated = createRunIsolated({ stateDirectory: '.tenet', view: kind });",
  "await runIsolated({ argv: ['sleep', seconds], cwd: '', limits: { wallMs: 900_000 }, root });",
].join('\n');

/**
 * Input of `startViewWorker`: the project, the kind of view, the image of the container backend if any, and how long
 * the command sleeps, which tells it apart from the commands of other tests.
 */
export type StartViewWorkerInput = Readonly<{ image?: string; kind: string; root: string; seconds: string }>;

/** Start a worker process that runs a long command on a view of the project, as a job's worker does. */
export function startViewWorker({ image, kind, root, seconds }: StartViewWorkerInput): ChildProcess {
  const backend = image !== undefined && { TENET_SANDBOX: 'container', TENET_SANDBOX_IMAGE: image };
  const commandArguments = ['--input-type=module', '--eval', WORKER, SANDBOX_URL, root, kind, seconds];

  return spawn(execPath, commandArguments, { env: { ...env, ...backend }, stdio: 'ignore' });
}
