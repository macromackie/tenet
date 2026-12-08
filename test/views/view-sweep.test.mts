/** A later run removes the views that killed workers left behind, and never a view whose owner may still use it. */
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readdir, readlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pid, platform } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import { Effect } from 'effect';
import { createViewTracker } from 'tenet/cases';
import { makeTempFolder } from './make-temp-folder.mts';

/** The id of this process's pid namespace, as a view's name carries it. */
async function readNamespace(): Promise<string> {
  const link = await readlink('/proc/self/ns/pid');

  return link.replaceAll(/\D/gv, '');
}

/** The id of a process that has ended. */
async function readDeadPid(): Promise<number> {
  const child = spawn('true');

  await once(child, 'exit');

  return child.pid ?? 0;
}

/** The names of views to leave in the temporary folder: one whose owner died, and those a sweep must keep. */
async function readViewNames(): Promise<Readonly<{ dead: string; kept: readonly string[] }>> {
  const namespace = await readNamespace();
  const deadPid = await readDeadPid();
  const dead = String(deadPid);
  const kept = [`tenet-view-${namespace}-1-alive0`, `tenet-view-${namespace}-${String(pid)}-mine00`, `tenet-view-other-${dead}-elsewh`, 'tenet-view-oldfmt'];

  return { dead: `tenet-view-${namespace}-${dead}-killed`, kept: kept.toSorted() };
}

/** Input of `makeViews`: the temporary folder, the views to make in it, and the file a dead view's stop command makes. */
type MakeViewsInput = Readonly<{ dead: string; kept: readonly string[]; marker: string; temp: string }>;

/** Make the views, each with an upper layer, and give the dead one a stop command, as a container's run records it. */
async function makeViews({ dead, kept, marker, temp }: MakeViewsInput): Promise<void> {
  const folders = [dead, ...kept].map((name) => join(temp, name, 'upper'));

  const making = Effect.forEach(folders, (folder) => Effect.promise(async () => await mkdir(folder, { recursive: true })), {
    concurrency: 1,
    discard: true,
  });

  await Effect.runPromise(making);

  const stop = JSON.stringify(['touch', marker]);
  const file = join(temp, dead, 'stop.json');

  await writeFile(file, stop);
}

async function checkNewViewStopsAndRemoves(context: TestContext): Promise<void> {
  const temp = await makeTempFolder({ context });
  const { dead, kept } = await readViewNames();
  const marker = join(temp, 'stopped');

  await makeViews({ dead, kept, marker, temp });

  const view = await createViewTracker().makeDirectory();

  await view.dispose();

  const left = await readdir(temp);
  const sortedLeft = left.toSorted();
  const expected = [...kept, 'stopped'].toSorted();

  assert.deepEqual(sortedLeft, expected);
}

void describe('view sweep', { skip: platform !== 'linux' }, () => {
  // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('a new view stops and removes the views of dead workers in its process namespace and nothing else', async (context) => await checkNewViewStopsAndRemoves(context));
});
