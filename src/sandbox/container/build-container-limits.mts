/** Builds memory, process, open-file, and optional CPU limit arguments for `docker run`. */
import type { CommandPlan } from '../command.mts';
import { CONTAINER_LIMITS } from './constants.mts';

/** Input of `buildContainerLimitArguments`. */
type BuildContainerLimitArgumentsInput = Readonly<{ limits: Pick<CommandPlan['limits'], 'cpuSeconds' | 'memoryBytes'> }>;

/** Builds container resource limit arguments for `docker run`. */
export function buildContainerLimitArguments({ limits }: BuildContainerLimitArgumentsInput): readonly string[] {
  const memory = String(limits.memoryBytes);
  const nofile = `nofile=${String(CONTAINER_LIMITS.maxOpenFiles)}`;
  const pids = String(CONTAINER_LIMITS.maxProcesses);
  const commandArguments = ['--memory', memory, '--memory-swap', memory, '--pids-limit', pids, '--ulimit', nofile];

  if (limits.cpuSeconds !== undefined) {
    const cpu = String(limits.cpuSeconds);
    const cpuLimit = `cpu=${cpu}:${cpu}`;

    commandArguments.push('--ulimit', cpuLimit);
  }

  return commandArguments;
}
