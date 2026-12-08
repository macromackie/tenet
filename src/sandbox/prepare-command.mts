import type { Result } from 'effect';
import type { IsolatedInput } from '../protocol/index.mts';
import { buildCommand } from './build-command.mts';
import type { CommandPlan, SandboxCommand } from './command.mts';
import type { ResolvedLimits } from './limits.mts';
import type { View } from './overlay/index.mts';
import { type PreparedScratchInput, prepareRunScratch } from './prepare-run-scratch.mts';
import { resolveCheckCommand, type ResolvedCheckCommand } from './resolve-check-command.mts';

/** Input of command preparation: the caller's input, the settings, the built view and the run's control group. */
export type PrepareCommandInput = Readonly<{
  cgroup: CommandPlan['cgroup'];
  input: IsolatedInput;
  limits: ResolvedLimits;
  settings: CommandPlan['settings'];
  view: View;
}>;

const HOST_BACKENDS: ReadonlySet<CommandPlan['settings']['backend']> = new Set(['linux', 'macos']);

type ResolvePlanCommandInput = Readonly<{
  argv: readonly string[];
  env: Readonly<Record<string, string>>;
  settings: CommandPlan['settings'];
}>;

/** Rewrite host-executed `node` checks to the compiled Bun binary; containers bring their own toolchain. */
async function resolvePlanCommand({ argv, env, settings }: ResolvePlanCommandInput): Promise<ResolvedCheckCommand> {
  if (HOST_BACKENDS.has(settings.backend)) {
    return await resolveCheckCommand({ argv, env, path: settings.path });
  }

  return { argv, env, readableFiles: [] };
}

/** Check the working folder and build the backend's command, or say why the run cannot start. */
export async function prepareCommand({ cgroup, input, limits, settings, view }: PrepareCommandInput): Promise<Result.Result<SandboxCommand, string>> {
  async function build({ filesList, scratch }: PreparedScratchInput): Promise<Result.Result<SandboxCommand, string>> {
    const resolved = await resolvePlanCommand({ argv: input.argv, env: input.env ?? {}, settings });

    const plan = {
      argv: resolved.argv,
      cgroup,
      cwd: input.cwd,
      env: resolved.env,
      filesList,
      limits,
      projectRoot: view.layers.project,
      readableFiles: resolved.readableFiles,
      scratch,
      settings,
      view: view.mount,
    };

    return await buildCommand(plan);
  }

  return await prepareRunScratch({ build, input, view });
}
