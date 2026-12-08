import { rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { kill } from 'node:process';
import { Effect, Result, Schedule } from 'effect';
import type { Cgroup } from './cgroup-types.mts';
import { readText } from './read-text.mts';

/** Input of `removeCgroup`. */
type RemoveCgroupInput = Readonly<{ cgroup: Cgroup }>;

/** A group is busy until its last process is reaped, so its removal is retried for up to a second. */
const RETRY_SCHEDULE = Schedule.spaced('20 millis');
const RETRY_TIMES = 50;
const REMOVE_CONCURRENCY = 1;

type RemoveDirectoryInput = Readonly<{ directory: string }>;

/** Input of `killMembers`: the group folder, as for `removeDirectory`. */
type KillMembersInput = RemoveDirectoryInput;

/** Kill every process still in the group, which a run leaves behind only when it was stopped. */
async function killMembers({ directory }: KillMembersInput): Promise<void> {
  const procs = join(directory, 'cgroup.procs');
  const text = await readText({ path: procs });
  const pids = text.split('\n').filter((line) => line.length > 0);

  for (const pid of pids) {
    const id = Number(pid);

    // A process may already be gone, which is fine.
    Result.try(() => kill(id, 'SIGKILL'));
  }
}

async function removeDirectory({ directory }: RemoveDirectoryInput): Promise<void> {
  await killMembers({ directory });

  const removing = Effect.tryPromise(async () => await rmdir(directory));
  const retried = Effect.retry(removing, { schedule: RETRY_SCHEDULE, times: RETRY_TIMES });
  const settled = Effect.result(retried);

  await Effect.runPromise(settled);
}

/** Kill what is left in a run's group and remove its folders. */
export async function removeCgroup({ cgroup }: RemoveCgroupInput): Promise<void> {
  const removing = Effect.forEach(cgroup.dirs, (directory) => Effect.promise(async () => await removeDirectory({ directory })), {
    concurrency: REMOVE_CONCURRENCY,
  });

  await Effect.runPromise(removing);
}
