/** Places a required sentence in a small project with a scripted model. */

import { Option } from 'effect';
import { placeClause, type Placed } from '../../../lead/index.mts';
import type { Contract } from '../../../protocol/index.mts';
import { type EventRecord, type Plan, prepareRun, type ScriptedModel } from '../survey/index.mts';

/** Input of `runPlace`. `path` is left out when the person gives no path. */
export type RunPlaceInput = {
  readonly contracts: readonly Contract[];
  readonly files: readonly (readonly [string, string])[];
  readonly path?: string;
  readonly plan: Plan;
  readonly sentence: string;
};

/** What placing returned, the model that played it, and the events it emitted. */
export type PlaceRun = { readonly model: ScriptedModel; readonly placed: Placed; readonly record: EventRecord };

const JOB_COST = 0.03;

/** Writes the project, then places the sentence as required by ada on 2026-11-30. */
export async function runPlace({ contracts, files, path, plan, sentence }: RunPlaceInput): Promise<PlaceRun> {
  const { model, ports, projectFiles, record, root } = await prepareRun({ costUsd: JOB_COST, files, plan });
  const named = Option.fromUndefinedOr(path);
  const placed = await placeClause({ ...ports, by: 'ada', contracts, files: projectFiles, home: { isPrivate: false, root, stateDirectory: `${root}/.tenet` }, on: '2026-11-30', path: named, sentence });

  return { model, placed, record };
}
