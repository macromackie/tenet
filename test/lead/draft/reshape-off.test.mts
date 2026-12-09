/** Tests that sorting and drafting change no file of the project. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { composeContracts, type Sorted } from 'tenet/lead';
import { buildDraftSubmit, buildScriptedModel, type PlanInput, recordEvents, runSort, type ScriptStep } from '../survey/index.mts';
import { type ComposeRun, planByJob, readTree } from './index.mts';

const FILES = [['src/report.txt', 'formats and writes'], ['src/sum.txt', 'adds numbers']] as const;

const MIXED = {
  imports: [],
  kind: 'mixed',
  path: 'src/report.txt',
  reason: 'Formats and writes a file.',
  split: [{ kind: 'function', path: 'src/report-format.txt' }, { kind: 'boundary', path: 'src/report-write.txt' }],
} as const;

type ComposeSortedInput = { readonly order: Sorted['order']; readonly root: string };

const SUM = { imports: [], kind: 'function', path: 'src/sum.txt', reason: '', split: [] } as const;

const SURVEY: ScriptStep = { arguments: { not_code: [], pieces: [MIXED, SUM] }, tool: 'submit' };
const DRAFT = buildDraftSubmit({ clauses: [['sum() of no numbers is 0.', 'observed', '']], governs: ['src/sum.txt'], kind: 'function', name: 'sum' });
const DRAFT_STEPS: ReadonlyMap<string, readonly ScriptStep[]> = new Map([['draft-src/sum.txt', [DRAFT]]]);
const planDraft = planByJob({ steps: DRAFT_STEPS });

/** Input of `planJob`: the input of a scripted model's plan. */
type PlanJobInput = PlanInput;

/** The survey job of the src folder is the only job whose name starts with survey. */
function planJob({ agent }: PlanJobInput): readonly ScriptStep[] {
  if (agent.job.startsWith('survey-')) {
    return [SURVEY];
  }

  return planDraft({ agent });
}

/** Drafts the sorted pieces of the project at `root`. */
async function composeSorted({ order, root }: ComposeSortedInput): Promise<ComposeRun['all']> {
  const model = buildScriptedModel({ costUsd: 0, plan: planJob });
  const record = recordEvents();
  const ports = { emit: record.emit, model: 'lead-model', runAgent: model.runAgent, tools: [] };
  const projectFiles = FILES.map(([path]) => path);

  return await composeContracts({ ...ports, contracts: [], files: projectFiles, home: { isPrivate: false, root, stateDirectory: `${root}/.tenet` }, order });
}

/** Clause: lead/with-reshape-off-no-file-is-moved-renamed-or-split. */
async function checkNothingMoves(): Promise<void> {
  const { root, sorted } = await runSort({ files: FILES, plan: planJob });
  const all = await composeSorted({ order: sorted.order, root });
  const tree = await readTree({ root });
  const mixed = sorted.pieces.find((piece) => piece.kind === 'mixed');

  assert.deepEqual(tree, FILES);
  assert.equal(all.composed.length, 1);
  assert.equal(mixed?.split.length, 2);
}

/** When `reshape = "off"` (`includeMixed: true`), `mixed` pieces stay governable as `boundary` instead of being dropped. */
async function checkIncludeMixedKeepsMixedAsBoundary(): Promise<void> {
  const { sorted } = await runSort({ files: FILES, includeMixed: true, plan: planJob });
  const report = sorted.order.find((piece) => piece.path === 'src/report.txt');

  assert.equal(sorted.order.length, 2);
  assert.equal(report?.kind, 'boundary');
}

void describe('reshape off', () => {
  void it('moves, renames and splits no file while sorting and drafting', async () => await checkNothingMoves());
  void it('keeps mixed pieces governable as boundary when includeMixed is enabled', async () => await checkIncludeMixedKeepsMixedAsBoundary());
});
