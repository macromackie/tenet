import { Result } from 'effect';
import { settle } from '../cases/index.mts';
import { buildLinuxCommand } from './build-linux-command.mts';
import { buildMacosCommand } from './build-macos-command.mts';
import type { CommandPlan, SandboxCommand } from './command.mts';
import { buildContainerCommand } from './container/index.mts';
import { readMessage } from './process/index.mts';
import { SandboxUnavailable } from './sandbox-error.mts';

async function dispatchBackend(plan: CommandPlan): Promise<SandboxCommand> {
  switch (plan.settings.backend) {
    case 'container': {
      return await buildContainerCommand(plan);
    }
    case 'linux': {
      return await buildLinuxCommand(plan);
    }
    case 'macos': {
      return await buildMacosCommand(plan);
    }
    case 'unsupported': {
      throw new SandboxUnavailable({
        message: 'the sandbox isolates commands on Linux with bubblewrap, on macOS with sandbox-exec, or with TENET_SANDBOX=container',
      });
    }
  }
}

/** Build the host command for a plan with the backend the settings chose, or say why it cannot be built. */
export async function buildCommand(plan: CommandPlan): Promise<Result.Result<SandboxCommand, string>> {
  async function dispatchPlan(): Promise<SandboxCommand> {
    return await dispatchBackend(plan);
  }

  const built = await settle({ run: dispatchPlan });

  return Result.mapError(built, readMessage);
}
