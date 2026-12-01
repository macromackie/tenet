import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Effect, Option } from 'effect';
import { guardSignals } from './guard-signals.mts';
import { readViewOwner, VIEW_PREFIX, type ViewOwner } from './read-view-owner.mts';
import { removeDeadViews, STOP_FILE } from './remove-dead-views.mts';
import { runStopCommand } from './run-stop-command.mts';

/** How many views are stopped and removed at once while the worker stops. */
const STOP_CONCURRENCY = 4;

/** A live view's folder, and `dispose`, which removes it. */
type ViewDirectory = Readonly<{ directory: string; dispose: () => Promise<void> }>;

/** The step that kills the process group of the command running on a view and waits for the command to exit. */
type Halt = () => Promise<void>;

/** What a live view holds: the step that kills its running command, once it has one, and its host stop command. */
type LiveView = Readonly<{ halt: Option.Option<Halt>; stop: readonly string[] }>;

/** Input of `setStop`: a live view's folder and the host command that stops what still uses it, such as a container. */
type SetStopInput = Readonly<{ directory: string; stop: readonly string[] }>;

/** Input of `setHalt`: a live view's folder and the step that kills the command just started on it. */
type SetHaltInput = Readonly<{ directory: string; halt: Halt }>;

/** Input of `makeViewFolder`: the owner of this process's views, and the temporary folder they live in. */
type MakeViewFolderInput = Readonly<{ owner: ViewOwner; temp: string }>;

/**
 * The views of one owner, such as one sandbox. `makeDirectory` makes a view folder in the temporary folder, after removing
 * what killed runs left there. `setStop` records the command that stops what uses a view, in the view's folder too, so
 * a later run can stop it when this worker was killed. `setHalt` records, in memory only, the step that kills the
 * process group of the command running on a view; a command started on a view that is already gone is killed at once.
 * When the worker is stopped by a signal, every live view's command is killed and waited for, its stop command runs,
 * and its folder is removed, before the worker ends.
 */
export type ViewTracker = Readonly<{
  makeDirectory: () => Promise<ViewDirectory>;
  setHalt: (input: SetHaltInput) => void;
  setStop: (input: SetStopInput) => Promise<void>;
}>;

async function stopAndRemove([directory, view]: readonly [string, LiveView]): Promise<void> {
  if (Option.isSome(view.halt)) {
    await view.halt.value();
  }

  await runStopCommand(view.stop);
  await rm(directory, { force: true, recursive: true });
}

/** Stop and remove the given views, a few at a time. */
async function removeViews(views: readonly (readonly [string, LiveView])[]): Promise<void> {
  const removing = Effect.forEach(views, (entry) => Effect.promise(async () => await stopAndRemove(entry)), {
    concurrency: STOP_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(removing);
}

/** Input of `writeStopFile`: a live view's folder and its stop command. */
type WriteStopFileInput = SetStopInput;

/** Write a view's stop command into its folder, where a later run finds it when this worker was killed. */
async function writeStopFile({ directory, stop }: WriteStopFileInput): Promise<void> {
  const file = join(directory, STOP_FILE);
  const text = JSON.stringify(stop);

  await writeFile(file, text);
}

/** Make a view folder in the temporary folder, named after its owner, and return its real path. */
async function makeViewFolder({ owner, temp }: MakeViewFolderInput): Promise<string> {
  const prefix = join(temp, `${VIEW_PREFIX}${owner.namespace}-${owner.pid}-`);
  const created = await mkdtemp(prefix);

  return await realpath(created);
}

/**
 * The sweep of one tracker: the first view in a temporary folder waits for what killed runs left there to be removed,
 * and later views wait for the same sweep.
 */
function createSweeper(): (input: MakeViewFolderInput) => Promise<void> {
  const sweeps = new Map<string, Promise<void>>();

  return async function removeDeadViewsOnce(input: MakeViewFolderInput): Promise<void> {
    const sweep = sweeps.get(input.temp) ?? removeDeadViews(input);

    sweeps.set(input.temp, sweep);
    await sweep;
  };
}

/** Create the tracker of one owner's views. Signal listeners are attached only while it has a live view. */
export function createViewTracker(): ViewTracker {
  const liveViews = new Map<string, LiveView>();
  const removeDeadViewsOnce = createSweeper();

  // The views are taken out first, so a command that starts while they are removed finds its view gone and is killed.
  async function removeAll(): Promise<void> {
    const views = [...liveViews];

    liveViews.clear();
    await removeViews(views);
  }

  const guard = guardSignals({ cleanUp: removeAll });

  async function release(directory: string): Promise<void> {
    await rm(directory, { force: true, recursive: true });
    liveViews.delete(directory);

    if (liveViews.size === 0) {
      guard.detach();
    }
  }

  async function makeDirectory(): Promise<ViewDirectory> {
    const temp = tmpdir();
    const owner = await readViewOwner();

    await removeDeadViewsOnce({ owner, temp });

    const directory = await makeViewFolder({ owner, temp });

    if (liveViews.size === 0) {
      guard.attach();
    }

    const view: LiveView = { halt: Option.none(), stop: [] };

    liveViews.set(directory, view);

    async function dispose(): Promise<void> {
      await release(directory);
    }

    return { directory, dispose };
  }

  function setHalt({ directory, halt }: SetHaltInput): void {
    const view = liveViews.get(directory);

    if (view === undefined) {
      void halt();

      return;
    }

    const held = Option.some(halt);

    liveViews.set(directory, { ...view, halt: held });
  }

  async function setStop({ directory, stop }: SetStopInput): Promise<void> {
    const view = liveViews.get(directory);

    if (view === undefined || stop.length === 0) {
      return;
    }

    liveViews.set(directory, { ...view, stop });
    await writeStopFile({ directory, stop });
  }

  return { makeDirectory, setHalt, setStop };
}
