/** Runs a survey on a small project with a scripted model. */

import { sortPieces, type Exemption, type Sorted } from 'tenet/lead';
import type { Contract } from 'tenet/protocol';
import { prepareRun } from './prepare-run.mts';
import type { EventRecord } from './record-events.mts';
import type { Plan, ScriptedModel } from './scripted-model.mts';

/** Input of `runSort`. */
type RunSortInput = {
  readonly contracts?: readonly Contract[];
  readonly exempt?: readonly Exemption[];
  readonly files: readonly (readonly [string, string])[];
  readonly includeMixed?: boolean;
  readonly paths?: readonly string[];
  readonly plan: Plan;
};

/** The survey's result, the model that played it, the events it emitted and the project root. */
type SortRun = {
  readonly model: ScriptedModel;
  readonly record: EventRecord;
  readonly root: string;
  readonly sorted: Sorted;
};

/** The cost of each scripted job. */
const JOB_COST = 0.01;

/** Writes the project, then surveys every file of it. */
export async function runSort({ contracts = [], exempt = [], files, includeMixed = false, paths = [], plan }: RunSortInput): Promise<SortRun> {
  const { model, ports, projectFiles, record, root } = await prepareRun({ costUsd: JOB_COST, files, plan });
  const sorted = await sortPieces({ ...ports, contracts, exempt, files: projectFiles, includeMixed, paths, root });

  return { model, record, root, sorted };
}
