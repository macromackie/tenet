import { Result } from 'effect';
import { createViewTracker } from '../cases/index.mts';
import type { Isolated, IsolatedInput, RunIsolated } from '../protocol/index.mts';
import type { WarmContainerPool } from './container/index.mts';
import type { ViewKind } from './overlay/index.mts';
import { closeInherited } from './process/index.mts';
import { type Backend, readSandboxSettings, type SandboxSettings } from './settings.mts';
import { decideViewKind, readRunViewKind, runWithView } from './view/index.mts';

/**
 * Input of `createRunIsolated`. `stateDirectory` is the run's state directory, absolute or relative to each root. `signal`
 * is the job's: when it aborts, every command still running is stopped at once and its view removed. `pool`, when
 * provided, reuses warm containers across copy-view container runs until closed. `view` forces a kind of view; left
 * out, the sandbox decides once, on its first run, which kind the machine allows, as the preflight does.
 */
type CreateRunIsolatedInput = Readonly<{ pool?: WarmContainerPool; signal?: AbortSignal; stateDirectory: string; view?: ViewKind }>;

/** Decide the kind of view this machine allows. */
async function decide(settings: SandboxSettings): Promise<ViewKind> {
  const found = await decideViewKind({ settings });

  // A machine that runs no probe gets a copy, and its runs fail on their own with the reason.
  return Result.getOrElse(found, (): ViewKind => 'copy');
}

/**
 * The sandbox of one run. Each call runs one command in isolation on a view of the project of its own: an overlay of
 * the project and the case's own files where the machine allows one, and a copy otherwise. The case's edits or tree
 * are applied to the view, `.git`, the exam's answers and the run's state directory but for its private contract
 * folders are left out of it, and the project itself is never written. A view or start failure ends as `spawn` with the
 * reason in `output`. With `files`, the command finds them listed in the file that `TENET_FILES` names. The view is
 * removed when the command ends. When the worker is stopped by a signal while it runs, the command's process group is
 * killed and the view removed before the worker ends. No command holds a file that the worker was started with: those
 * are closed once, before the first command starts.
 */
export function createRunIsolated({ pool, signal = new AbortController().signal, stateDirectory, view }: CreateRunIsolatedInput): RunIsolated {
  const tracker = createViewTracker();
  const decidedKinds = new Map<Backend, Promise<ViewKind>>();
  const closing = closeInherited();

  async function readKind(settings: SandboxSettings): Promise<ViewKind> {
    if (view !== undefined) {
      return view;
    }

    const kind = decidedKinds.get(settings.backend) ?? decide(settings);

    decidedKinds.set(settings.backend, kind);

    return await kind;
  }

  return async function runIsolated(input: IsolatedInput): Promise<Isolated> {
    await closing;

    const settings = readSandboxSettings();
    const allowed = await readKind(settings);
    const kind = await readRunViewKind({ kind: allowed, root: input.root, settings });

    return await runWithView({ input, kind, settings, signal, stateDirectory, tracker, ...(pool !== undefined && { pool }) });
  };
}
