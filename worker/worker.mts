/**
 * The Tenet worker. It reads one request line from standard input, runs that job, writes its events to standard
 * output and ends with exactly one `done` event.
 */
import { Console } from 'node:console';

// ast-grep-ignore: stream-imports-typescript -- The entry point hands standard output to the event writer, its only writer.
import { exit, stderr, stdin, stdout } from 'node:process';
import { handlers, runWorker } from './jobs/index.mts';

/** The exit code when no `done` event could be written, which the CLI reports as a broken worker. */
const BROKEN = 1;

/** Runs the worker and exits. */
async function main(): Promise<void> {
  // oxlint-disable-next-line no-restricted-properties -- Standard output carries events only, so console output from any library goes to standard error.
  globalThis.console = new Console({ stderr, stdout: stderr });

  const { isDelivered } = await runWorker({ handlers, input: stdin, output: stdout });

  // The job has ended. Exiting stops whatever a cancelled handler left running.
  if (isDelivered) {
    exit(0);
  }

  exit(BROKEN);
}

// oxlint-disable-next-line node/no-top-level-await -- The CLI owns this process; nothing imports this module.
await main();
