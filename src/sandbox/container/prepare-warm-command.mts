/** Prepares one copy-view run for execution inside an acquired warm container slot. */
import { Result } from 'effect';
import type { IsolatedInput } from '../../protocol/index.mts';
import type { SandboxCommand } from '../command.mts';
import type { View } from '../overlay/index.mts';
import { type PreparedScratchInput, prepareRunScratch } from '../prepare-run-scratch.mts';
import { buildWarmExecCommand } from './build-warm-exec-command.mts';
import type { CopyViewMount, WarmSlot } from './constants.mts';
import { prepareWarmSlot } from './stage-warm-slot.mts';

/** Input of `prepareWarmCommand`: a copy view, its run input, and an acquired warm container slot. */
type PrepareWarmCommandInput = Readonly<{
  input: IsolatedInput;
  mount: CopyViewMount;
  slot: WarmSlot;
  view: View;
}>;

/** Validates `cwd`, stages the copy view into the warm slot, and builds its `docker exec` command. */
export async function prepareWarmCommand({ input, mount, slot, view }: PrepareWarmCommandInput): Promise<Result.Result<SandboxCommand, string>> {
  async function build({ filesList }: PreparedScratchInput): Promise<Result.Result<SandboxCommand, string>> {
    const filesPathInContainer = await prepareWarmSlot({ filesList, mount, slot });
    const command = buildWarmExecCommand({ argv: input.argv, cwd: input.cwd, env: input.env ?? {}, filesPathInContainer, projectRoot: view.layers.project, slot });

    return Result.succeed(command);
  }

  return await prepareRunScratch({ build, input, view });
}
