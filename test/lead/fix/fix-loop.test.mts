/** Tests of the fix loop: retry on rejection, the end-of-run drop loop, empty patches, and composed fixes. */

import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { describe, it, type TestContext } from 'node:test';
import { Result, Schema } from 'effect';
import { hashBytes } from 'tenet/cases';
import { fixTargets } from 'tenet/lead';
import { Event } from 'tenet/protocol';
import { buildSubmitted } from '../find/index.mts';
import { buildFixScene, FEE_TARGET, OTHER_TARGET, REFUNDS } from './build-fix-scene.mts';
import { buildPatch } from './build-patch.mts';

const EXPECTED_PATCH_ATTEMPTS = 3;

const encodeEvent = Schema.encodeUnknownResult(Event, { onExcessProperty: 'error' });
const FLOOR = buildPatch({ find: 'Math.ceil(cents)', replace: 'Math.floor(cents)' });
const TRUNC = buildPatch({ find: 'Math.ceil(cents)', replace: 'Math.trunc(cents)' });
const STALE = buildPatch({ find: 'Math.ceil(cents)', replace: 'Math.round(cents)' });
const FEE = buildPatch({ find: 'fee = 2', replace: 'fee = 3' });
const FIXED = REFUNDS.replace('Math.ceil(cents)', 'Math.floor(cents)');
const BOTH = FIXED.replace('fee = 2', 'fee = 3');
const REFUNDS_BYTES = Buffer.from(REFUNDS);
const FIXED_BYTES = Buffer.from(FIXED);
const END_REASON = 'the fixed suite failed with every kept fix applied, and this was the last one kept';

function readPatchEvents(emitted: readonly Event[]): readonly Extract<Event, { event: 'patch' }>[] {
  const encoded = emitted.map((event) => encodeEvent(event));
  const valid = encoded.every((result) => Result.isSuccess(result));

  assert.ok(valid, 'every emitted event matches the protocol schema');

  return emitted.filter((event) => event.event === 'patch');
}

/** Clause: a-fix-is-kept-only-when-every-affected-keeper-finds-its-contract (a rejected patch is retried with the keeper's reason). */
async function checkRejectedThenAccepted(context: TestContext): Promise<void> {
  const scene = await buildFixScene({ context, outcomes: [TRUNC, FLOOR], suite: [true, true], verdicts: [['violated', 'trunc still rounds negatives up'], ['holds', 'fine']] });
  const report = await fixTargets({ context: scene.fixContext, emit: scene.emit, targets: scene.targets });
  const [first, second] = scene.agent.inputs;
  const tools = first?.tools.map((tool) => tool.name);

  assert.deepEqual([report.kept.length, report.dropped.length, scene.agent.inputs.length, tools], [1, 0, 2, ['read', 'read']]);
  assert.match(second?.message ?? '', /trunc still rounds negatives up/v);
  assert.deepEqual(scene.checked[1], [{ find: 'Math.ceil(cents)', path: 'src/refunds.ts', replace: 'Math.floor(cents)' }]);
}

/** Clause: a-fix-is-kept-only-when-every-affected-keeper-finds-its-contract (a kept fix becomes one patch event, and the project is not written). */
async function checkPatchEvent(context: TestContext): Promise<void> {
  const scene = await buildFixScene({ context, outcomes: [FLOOR], suite: [true, false], verdicts: [] });

  await fixTargets({ context: scene.fixContext, emit: scene.emit, targets: scene.targets });

  const [patch] = readPatchEvents(scene.emitted);
  const original = hashBytes({ bytes: REFUNDS_BYTES });
  const file = `${scene.root}/src/refunds.ts`;
  const onDisk = await readFile(file, 'utf-8');

  assert.deepEqual([patch?.files, patch?.fixes, patch?.accepted_by], [[{ content: FIXED, original, path: 'src/refunds.ts' }], [{ clause: scene.targets[0]?.clause.id, contract: 'refunds' }], ['refunds']]);
  assert.match(patch?.diff ?? '', /-export const cap = \(cents: number\): number => Math\.ceil\(cents\);\n\+export const cap/v);
  assert.equal(onDisk, REFUNDS, 'the project is never written');
  assert.equal(scene.suiteRuns.length, 1, 'a single kept fix is not redundantly re-run through the fixed suite');
}

/** Clause: a-fix-is-kept-only-when-every-affected-keeper-finds-its-contract (an unverified clause rejects the patch, up to the attempt limit). */
async function checkUnverifiedRejectsUntilLimit(context: TestContext): Promise<void> {
  const verdicts = [['unverified', 'the keeper could not finish'], ['unverified', 'still'], ['unverified', 'again']] as const;
  const scene = await buildFixScene({ context, outcomes: [FLOOR, FLOOR, FLOOR, FLOOR], verdicts });
  const report = await fixTargets({ context: scene.fixContext, emit: scene.emit, targets: scene.targets });

  assert.deepEqual([report.kept.length, scene.agent.inputs.length, scene.emitted.length], [0, EXPECTED_PATCH_ATTEMPTS, 0]);
  assert.match(report.dropped[0]?.reason ?? '', /unverified: again/v);
}

/** Clause: a-fix-is-kept-only-when-every-affected-keeper-finds-its-contract (an empty patch is a valid result). */
async function checkEmptyPatch(context: TestContext): Promise<void> {
  const empty = buildSubmitted({ submitted: { edits: [], summary: 'the cap is load-bearing' } });
  const scene = await buildFixScene({ context, outcomes: [empty], suite: [], verdicts: [] });
  const report = await fixTargets({ context: scene.fixContext, emit: scene.emit, targets: scene.targets });

  assert.deepEqual([report.kept, scene.emitted, scene.checked, scene.suiteRuns], [[], [], [], []]);
  assert.match(report.dropped[0]?.reason ?? '', /no fix: the cap is load-bearing/v);
}

/** Clause: a-fix-is-kept-only-when-every-affected-keeper-finds-its-contract (the suite runs once more, and fixes drop last first until it passes). */
async function checkEndOfRunDrop(context: TestContext): Promise<void> {
  const scene = await buildFixScene({ context, outcomes: [FLOOR, FEE], suite: [true, true, false, true], verdicts: [] });
  const targets = [...scene.targets, OTHER_TARGET];
  const report = await fixTargets({ context: scene.fixContext, emit: scene.emit, targets });
  const patches = readPatchEvents(scene.emitted);

  const runSizes = scene.suiteRuns.map((edits) => edits.length);
  const summaries = report.kept.map((fix) => fix.summary);
  const reasons = report.dropped.map((fix) => fix.reason);
  const contents = patches.map((patch) => patch.files[0]?.content);

  assert.deepEqual([runSizes, summaries, reasons, contents], [[1, 2, 2, 1], ['replace Math.ceil(cents)'], [END_REASON], [FIXED]]);
}

/** Clause: a-fix-is-kept-only-when-every-affected-keeper-finds-its-contract (a contract that accepted a kept fix holds, so its next bug needs no patch). */
async function checkCoveredTarget(context: TestContext): Promise<void> {
  const scene = await buildFixScene({ context, outcomes: [FLOOR], verdicts: [] });
  const report = await fixTargets({ context: scene.fixContext, emit: scene.emit, targets: [...scene.targets, FEE_TARGET] });
  const fixes = readPatchEvents(scene.emitted).map((patch) => patch.fixes.map((fixed) => fixed.clause));

  assert.deepEqual([scene.agent.inputs.length, report.kept.length, report.dropped, fixes], [1, 1, [], [[scene.targets[0]?.clause.id, FEE_TARGET.clause.id]]]);
}

/** Two fixes of one file compose, and a patch whose edits no longer apply is rejected and written again. */
async function checkComposedFixes(context: TestContext): Promise<void> {
  const scene = await buildFixScene({ context, outcomes: [FLOOR, STALE, FEE], verdicts: [] });
  const targets = [...scene.targets, OTHER_TARGET];
  const report = await fixTargets({ context: scene.fixContext, emit: scene.emit, targets });
  const second = readPatchEvents(scene.emitted).at(1)?.files.at(0);
  const afterFirst = hashBytes({ bytes: FIXED_BYTES });
  const messages = scene.agent.inputs.map((input) => input.message);

  assert.equal(report.kept.length, 2);
  assert.match(messages[2] ?? '', /does not apply on top of the fixes kept so far/v);
  assert.match(messages[1] ?? '', /Fixes kept earlier in this run/v);
  assert.deepEqual([second?.original, second?.content], [afterFirst, BOTH]);
}

/** Clause: a-fix-is-kept-only-when-every-affected-keeper-finds-its-contract (a patch that edits an ungoverned test file is rejected and retried). */
async function checkTestFileEditRejected(context: TestContext): Promise<void> {
  const testEdit = buildSubmitted({
    submitted: {
      edits: [
        { find: 'Math.ceil(cents)', path: 'src/refunds.ts', replace: 'Math.floor(cents)' },
        { find: 'expect(1)', path: 'tests/test_refunds.ts', replace: 'expect(2)' },
      ],
      summary: 'edit code and weaken test',
    },
  });

  const scene = await buildFixScene({ context, outcomes: [testEdit, FLOOR], suite: [true], verdicts: [] });
  const report = await fixTargets({ context: scene.fixContext, emit: scene.emit, targets: scene.targets });

  assert.equal(report.kept.length, 1);
  assert.equal(scene.agent.inputs.length, 2);
  assert.match(scene.agent.inputs[1]?.message ?? '', /edits test file "tests\/test_refunds\.ts"/v);
}

void describe('lead fixTargets', () => {
  void it('retries a patch one keeper rejected with its reason, keeps the next and emits its patch', async (context) => await checkRejectedThenAccepted(context));
  void it('emits one patch event with the new content and the original hash, and never writes the project', async (context) => await checkPatchEvent(context));
  void it('rejects on an unverified clause and drops the bug after the attempt limit', async (context) => await checkUnverifiedRejectsUntilLimit(context));
  void it('treats an empty patch as no fix and emits nothing', async (context) => await checkEmptyPatch(context));
  void it('drops kept fixes last first until the final suite run passes', async (context) => await checkEndOfRunDrop(context));
  void it('needs no patch for a bug of a contract that accepted a kept fix', async (context) => await checkCoveredTarget(context));
  void it('composes fixes of one file and rewrites a patch that no longer applies', async (context) => await checkComposedFixes(context));
  void it('rejects a patch that edits an ungoverned test file and retries with production-only guidance', async (context) => await checkTestFileEditRejected(context));
});
