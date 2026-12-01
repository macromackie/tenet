/** Tests of the small rules the gate is built from. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import { classifyCases, isSelfGraded, readMissingKinds, readScriptState } from '../../gate/index.mts';
import type { CheckRun } from '../../protocol/index.mts';
import { buildContract, buildFakeSuite, buildInspectCase, buildStandardCases } from './support/index.mts';

type BuildRunInput = { readonly result: CheckRun['result'] };

function buildRun({ result }: BuildRunInput): CheckRun {
  return { clause: 'c', exit: 0, findings: [], ms: 1, output: '', result, run: ['node', result] };
}

const HOLDS = buildRun({ result: 'holds' });
const VIOLATED = buildRun({ result: 'violated' });
const ERROR = buildRun({ result: 'error' });

/** Clause: a-clause-is-settled-by-script-only-when-its-listed-checks-alone (how listed checks combine). */
function checkScriptState(): void {
  const states = [[], [HOLDS], [HOLDS, ERROR], [ERROR, VIOLATED], [HOLDS, VIOLATED]].map((runs) => readScriptState({ runs }));

  assert.deepEqual(states, ['holds', 'holds', 'unverified', 'violated', 'violated']);
}

/** Clause: an-exam-has-at-least-one-case-that-must-hold-one-bug-that-must. */
function checkMissingKinds(): void {
  const standard = buildStandardCases();
  const full = readMissingKinds({ cases: standard });
  const none = readMissingKinds({ cases: [] });

  assert.deepEqual(full, []);
  assert.deepEqual(none, ['must-hold', 'bug', 'rewrite']);
}

/** Clause: the-examiner-model-is-never-the-keeper-s-model. */
function checkSelfGraded(): void {
  const stated = buildContract({ pack: null });
  const packed = buildContract({ pack: 'typescript@1' });
  const edited = { ...packed, document: '# Refunds, as the project keeps them\n' };
  const same = { examiner: 'm', keeper: 'm' };

  const verdicts = [
    isSelfGraded({ contract: stated, models: same, needsReading: false }),
    isSelfGraded({ contract: packed, models: same, needsReading: false }),
    isSelfGraded({ contract: packed, models: same, needsReading: true }),
    isSelfGraded({ contract: edited, models: same, needsReading: false }),
    isSelfGraded({ contract: stated, models: { examiner: 'a', keeper: 'b' }, needsReading: true }),
  ];

  assert.deepEqual(verdicts, [true, false, true, true, false]);
}

/** Clauses: a-rewrite-case-must-pass-the-fixed-suite-when-one-is-configured, the-gate-applies-a-case-to-a-copy-of-the-project-and-never. */
async function checkStaleRewriteSkipsSuite(): Promise<void> {
  const inspectCase = buildInspectCase({ statuses: { 'trunc-for-floor': 'stale' } });
  const { runSuite, trees } = buildFakeSuite({ failing: [] });
  const cases = buildStandardCases();
  const screened = await classifyCases({ cases, inspectCase, root: '/project', runSuite });
  const staleName = Option.map(screened.stale, (exam) => exam.name);
  const stale = Option.getOrElse(staleName, () => 'none');
  const accepted = screened.accepted.map((exam) => exam.name);

  assert.deepEqual({ accepted, stale, suiteRuns: trees.length }, { accepted: ['as-is', 'ceil-instead-of-floor'], stale: 'trunc-for-floor', suiteRuns: 0 });
}

void describe('gate rules', () => {
  void it('combines listed check runs: a failure wins, then an error, and no run holds', () => checkScriptState());
  void it('names the kinds an exam lacks', () => checkMissingKinds());
  void it('treats equal model ids as self grading except for an unedited pack clause settled by script', () => checkSelfGraded());
  void it('reports a stale case and runs no suite on it', async () => await checkStaleRewriteSkipsSuite());
});
