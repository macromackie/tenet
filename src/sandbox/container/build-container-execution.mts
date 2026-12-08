/** Builds the `--user`, limit, and `--env` arguments for one-shot `docker run` commands. */
import type { CommandPlan } from '../command.mts';
import type { ViewMount } from '../overlay/index.mts';
import { buildContainerEnvArguments } from './build-container-env.mts';
import { buildContainerLimitArguments } from './build-container-limits.mts';
import { grantPathToUser } from './grant-path-to-user.mts';
import { readContainerUser } from './read-container-user.mts';

function readWritten(mount: ViewMount): string {
  if (mount.kind === 'copy') {
    return mount.root;
  }

  return mount.upper;
}

/** Resolves the container user, hands writable view layers to that user when needed, and returns user/limit/env flags. */
export async function buildContainerExecutionArguments(plan: CommandPlan): Promise<readonly string[]> {
  const user = await readContainerUser({ project: plan.projectRoot });
  const written = readWritten(plan.view);

  await grantPathToUser({ path: written, user });

  const userFlag = ['--user', `${String(user.uid)}:${String(user.gid)}`];
  const limits = buildContainerLimitArguments({ limits: plan.limits });
  const env = buildContainerEnvArguments({ env: plan.env, filesList: plan.filesList });

  return [...userFlag, ...limits, ...env];
}
