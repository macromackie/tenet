/** Drafts contracts for given pieces of a small project with a scripted model. */

import { composeContracts, type KindPiece } from '../../../lead/index.mts';
import type { Contract } from '../../../protocol/index.mts';
import { type EventRecord, type Plan, prepareRun, type ScriptedModel } from '../survey/index.mts';

/** Input of `runCompose`. */
export type RunComposeInput = {
  readonly contracts?: readonly Contract[];
  readonly files: readonly (readonly [string, string])[];
  readonly isPrivate?: boolean;
  readonly order: readonly KindPiece[];
  readonly plan: Plan;
};

/** What the drafts returned, the model that played them, and the events they emitted. */
export type ComposeRun = { readonly all: Awaited<ReturnType<typeof composeContracts>>; readonly model: ScriptedModel; readonly record: EventRecord };

const JOB_COST = 0.02;

/** Writes the project, then drafts each piece in order. */
export async function runCompose({ contracts = [], files, order, plan, isPrivate = false }: RunComposeInput): Promise<ComposeRun> {
  const { model, ports, projectFiles, record, root } = await prepareRun({ costUsd: JOB_COST, files, plan });
  const all = await composeContracts({ ...ports, contracts, files: projectFiles, home: { isPrivate, root, stateDirectory: `${root}/.tenet` }, order });

  return { all, model, record };
}
