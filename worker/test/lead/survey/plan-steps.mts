/** A plan that plays the same steps in every job. */

import type { Plan, ScriptStep } from './scripted-model.mts';

/** Input of `planSteps`. */
export type PlanStepsInput = { readonly steps: readonly ScriptStep[] };

/** Returns a plan that calls the given steps in order, whatever the job. */
export function planSteps({ steps }: PlanStepsInput): Plan {
  function plan(): readonly ScriptStep[] {
    return steps;
  }

  return plan;
}
