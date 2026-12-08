import { randomUUID } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { Option } from 'effect';
import { type CommandPlan, FILES_LIST, type SandboxCommand } from '../command.mts';
import { buildVolumeArguments } from '../overlay/index.mts';
import { SandboxUnavailable } from '../sandbox-error.mts';
import { buildContainerExecutionArguments } from './build-container-execution.mts';
import { DOCKER, HARDENING, SCRATCH_DIRECTORY, SCRATCH_SIZE } from './constants.mts';

function buildFilesListArguments(plan: CommandPlan): readonly string[] {
  const commandArguments = Option.map(plan.filesList, (list) => ['--volume', `${list}:${join(SCRATCH_DIRECTORY, FILES_LIST)}:ro`]);

  return Option.getOrElse(commandArguments, () => []);
}

/**
 * Build a `docker run` command with networking disabled, a read-only image, a private `/tmp` with the list of governed
 * files read-only in it, and the view mounted at the project's own path.
 */
export async function buildContainerCommand(plan: CommandPlan): Promise<SandboxCommand> {
  if (Option.isNone(plan.settings.image)) {
    throw new SandboxUnavailable({ message: 'TENET_SANDBOX=container needs an image name in TENET_SANDBOX_IMAGE' });
  }

  const name = `tenet-${randomUUID()}`;
  const viewDirectory = dirname(plan.scratch);
  const label = `tenet.view=${basename(viewDirectory)}`;
  const isolation = ['run', '--rm', '--init', '--name', name, '--label', label, '--network', 'none', '--read-only', ...HARDENING];
  const scratch = ['--tmpfs', `${SCRATCH_DIRECTORY}:rw,exec,size=${SCRATCH_SIZE}`, ...buildFilesListArguments(plan)];
  const project = [...buildVolumeArguments({ mount: plan.view, project: plan.projectRoot }), '--workdir', join(plan.projectRoot, plan.cwd)];
  const execution = await buildContainerExecutionArguments(plan);

  return {
    commandArguments: [...isolation, ...scratch, ...project, ...execution, plan.settings.image.value, ...plan.argv],
    env: plan.settings.docker,
    file: DOCKER,
    hasStatusFd: false,
    stop: [DOCKER, 'rm', '--force', name],
  };
}
