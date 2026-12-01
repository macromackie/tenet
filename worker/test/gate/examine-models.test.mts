/** Tests of the rule that the examiner model is never the keeper's model, and of stale cases. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import {
  buildContract,
  buildFakeRead,
  buildInspectCase,
  buildReadingScript,
  CATCHES_BUG,
  LAX,
  runExamScenario,
} from './support/index.mts';

const SAME_MODELS = { examiner: 'shared/model', keeper: 'shared/model' } as const;

const UNSETTLED = { checks: [], sentence: 'blake3:sentence', settled_by: 'none' } as const;

/** Clause: the-examiner-model-is-never-the-keeper-s-model. */
async function checkEqualModelsRefused(): Promise<void> {
  const { examined, runnerTrees } = await runExamScenario({ overrides: { models: SAME_MODELS }, rows: [['cap', CATCHES_BUG]] });
  const refusal = Option.getOrElse(examined.refusal, () => 'none');

  assert.equal(refusal, 'same_models');
  assert.deepEqual(examined.entry, UNSETTLED);
  assert.equal(runnerTrees.length, 0);
}

/** Clause: the-examiner-model-is-never-the-keeper-s-model (pack cases need no examiner when a script settles). */
async function checkPackScriptNeedsNoExaminer(): Promise<void> {
  const contract = buildContract({ pack: 'typescript@1' });
  const { examined } = await runExamScenario({ overrides: { contract, models: SAME_MODELS }, rows: [['cap', CATCHES_BUG]] });

  assert.equal(examined.entry.settled_by, 'script');
}

/** Clause: the-examiner-model-is-never-the-keeper-s-model (a pack clause that needs a reading still refuses). */
async function checkPackReadingRefused(): Promise<void> {
  const contract = buildContract({ pack: 'typescript@1' });
  const answers = buildReadingScript({});
  const { read, trees } = buildFakeRead({ answers });
  const { examined } = await runExamScenario({ overrides: { contract, models: SAME_MODELS, read }, rows: [['lax', LAX]] });
  const refusal = Option.getOrElse(examined.refusal, () => 'none');

  assert.equal(refusal, 'same_models');
  assert.equal(examined.entry.exam, undefined);
  assert.equal(trees.length, 0);
}

/** Clause: the-gate-applies-a-case-to-a-copy-of-the-project-and-never (a stale case voids the exam). */
async function checkStaleCaseVoidsExam(): Promise<void> {
  const inspectCase = buildInspectCase({ statuses: { 'trunc-for-floor': 'stale' } });
  const { examined, runnerTrees } = await runExamScenario({ overrides: { inspectCase }, rows: [['cap', CATCHES_BUG]] });
  const refusal = Option.getOrElse(examined.refusal, () => 'none');

  assert.equal(refusal, 'stale_case');
  assert.deepEqual(examined.entry, UNSETTLED);
  assert.deepEqual(examined.rejectedCases, [{ name: 'trunc-for-floor', why: 'its edits no longer apply to the code' }]);
  assert.equal(runnerTrees.length, 0);
}

void describe('gate models and stale cases', () => {
  void it('refuses to run when the examiner model is the keeper model', async () => await checkEqualModelsRefused());
  void it('lets a script settle a pack clause when the two model ids are equal', async () => await checkPackScriptNeedsNoExaminer());
  void it('refuses a pack clause that needs a reading when the two model ids are equal', async () => await checkPackReadingRefused());
  void it('voids the exam when a case no longer applies', async () => await checkStaleCaseVoidsExam());
});
