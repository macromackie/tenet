/** Serializes working-tree patch application across parallel `improve` piece rounds. */
import { Result } from 'effect';
import { createLimiter } from '../../../agent/index.mts';
import type { FixReport, ImproveSteps, PatchBugsInput } from '../../../lead/index.mts';
import { repairTargets } from '../repair-targets.mts';
import type { LoopContext } from './loop-context.mts';

/** Input of `buildPatchBugs`. */
type BuildPatchBugsInput = { readonly context: LoopContext };

/** Returns a `patchBugs` port that runs `repairTargets` through a 1-slot lane so parallel pieces never collide on disk. */
export function buildPatchBugs({ context }: BuildPatchBugsInput): ImproveSteps['patchBugs'] {
  const fixLane = createLimiter({ maxJobs: 1 });

  return async function patchBugs({ targets }: PatchBugsInput): Promise<Result.Result<FixReport, string>> {
    async function runPatch(): Promise<Result.Result<FixReport, string>> {
      const contracts = context.state.listContracts();
      const report = await repairTargets({ contracts, models: context.state.models, ports: context.ports, targets });

      return Result.succeed(report);
    }

    return await fixLane.run({ runTask: runPatch });
  };
}
