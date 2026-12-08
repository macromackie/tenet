/** Runs the resume child process, and kills it with SIGKILL once its read tool has started. */
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Effect, Result } from 'effect';
import { settle } from 'tenet/cases';

const CHILD_URL = new URL('resume-child.mts', import.meta.url);
const CHILD = fileURLToPath(CHILD_URL);
const POLL_INTERVAL_MS = 25;

/** Input of `runResumeChild`. */
type RunResumeChildInput = {
  readonly baseUrl: string;
  /** A folder for the child's report and marker. */
  readonly folder: string;
  /** True makes the read tool hang, and the child is killed with SIGKILL once it does. */
  readonly shouldKill: boolean;
  readonly stateDirectory: string;
};

type WaitForMarkerInput = { readonly child: ChildProcess; readonly marker: string };

async function hasFile(filePath: string): Promise<boolean> {
  async function checkAccess(): Promise<void> {
    await access(filePath);
  }

  const settled = await settle({ run: checkAccess });

  return Result.isSuccess(settled);
}

/** Polls for the marker file until it appears or the child exits, avoiding macOS/Bun `fs.watch` missed events. */
async function waitForMarker({ child, marker }: WaitForMarkerInput): Promise<void> {
  const sleep = Effect.sleep(POLL_INTERVAL_MS);

  while (child.exitCode === null) {
    // oxlint-disable-next-line no-await-in-loop -- Polls briefly for the child's marker file until created or child exits.
    if (await hasFile(marker)) {
      return;
    }

    // oxlint-disable-next-line no-await-in-loop -- Sleeps between marker existence checks.
    await Effect.runPromise(sleep);
  }
}

type ReadMarkerArgumentInput = { readonly marker: string; readonly shouldKill: boolean };

/** The marker the child writes before it hangs, or an empty argument when it should run through. */
function readMarkerArgument({ shouldKill, marker }: ReadMarkerArgumentInput): string {
  if (shouldKill) {
    return marker;
  }

  return '';
}

type StartChildInput = RunResumeChildInput & { readonly marker: string; readonly report: string };

function startChild({ baseUrl, shouldKill, marker, report, stateDirectory }: StartChildInput): ChildProcess {
  const markerArgument = readMarkerArgument({ marker, shouldKill });

  return spawn(process.execPath, [CHILD, baseUrl, stateDirectory, markerArgument, report], { stdio: 'inherit' });
}

type KillWhenHungInput = { readonly child: ChildProcess; readonly closed: Promise<unknown>; readonly marker: string };

/** Kills the child with SIGKILL once its read tool has written the marker, and returns the signal that ended it. */
async function killWhenHung({ child, closed, marker }: KillWhenHungInput): Promise<string> {
  await waitForMarker({ child, marker });
  child.kill('SIGKILL');
  await closed;

  return String(child.signalCode);
}

/** Starts the child, kills it once its read tool hangs when asked, and returns its report or how it ended. */
export async function runResumeChild(input: RunResumeChildInput): Promise<string> {
  const marker = join(input.folder, 'reading');
  const report = join(input.folder, 'report.json');
  const child = startChild({ ...input, marker, report });
  const closed = once(child, 'close');

  if (input.shouldKill) {
    return await killWhenHung({ child, closed, marker });
  }

  await closed;

  return await readFile(report, 'utf-8');
}
