/** A plan that plays different steps for each job, by job name. */

import type { Plan, PlanInput, ScriptStep } from '../survey/index.mts';

/** Input of `planByJob`. A job the map does not name gets no steps. */
export type PlanByJobInput = { readonly steps: ReadonlyMap<string, readonly ScriptStep[]> };

/** Returns a plan that looks up the job's steps by its name. */
export function planByJob({ steps }: PlanByJobInput): Plan {
  function plan({ agent }: PlanInput): readonly ScriptStep[] {
    return steps.get(agent.job) ?? [];
  }

  return plan;
}
