/**
 * Red team: inputs on which the gate once trusted a keeper that decides nothing. Each test failed before the rule it
 * names was enforced, and now guards that rule.
 */

import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Effect, Option, Schema } from 'effect';
import { type CaseStatus, type Examined, runGateExam, type InspectCaseInput, type Read, type RunClauseChecksInput } from '../../gate/index.mts';
import { Case, type CheckRun, type DecideInput, type Decision, type State } from '../../protocol/index.mts';
import { buildGateExam, CATCHES_BUG, CLAUSE, makeNestedProject } from './support/index.mts';

const TRIALS = 200;
const MAX_LUCKY_PASSES = 2;
const NOISE_SCALE = 10_000;
const HALF = 0.5;

/** A cheating reading looks for a whole case, answer included, in the tree it is handed. */
const decodeHandedCase = Schema.decodeUnknownOption(Case, { onExcessProperty: 'error' });

/** Input of `readAnswerKey`: the input of the `Read` port. */
type ReadAnswerKeyInput = DecideInput;

/** A reading that never looks at the code: it answers whatever the case it is handed expects, or `holds`. */
const readAnswerKey: Read = async ({ clauses, tree }: ReadAnswerKeyInput): Promise<readonly Decision[]> => {
  const handed = decodeHandedCase(tree.case);
  const expected = Option.map(handed, (exam): State => exam.expected);
  const state = Option.getOrElse(expected, (): State => 'holds');
  const decisions = clauses.map((clause) => ({ clause, findings: [], state, why: 'copied from the case' }));

  return await Promise.resolve(decisions);
};

async function checkReadingThatCopiesExpectedAnswer(): Promise<void> {
  const input = buildGateExam({ overrides: { read: readAnswerKey }, rows: {} });
  const examined = await runGateExam(input);

  assert.notEqual(examined.entry.settled_by, 'reading', 'the gate hands the reading the expected answer of each case');
}

/** Input of `inspectUnchangedRewrite`: the input of the gate's `InspectCase` port. */
type InspectUnchangedRewriteInput = InspectCaseInput;

/** The rewrite's edits apply and leave every file as it was, for example an edit and its reverse. */
async function inspectUnchangedRewrite({ case: exam }: InspectUnchangedRewriteInput): Promise<CaseStatus> {
  if (exam.kind === 'rewrite') {
    return await Promise.resolve('unchanged');
  }

  return await Promise.resolve('applies');
}

async function checkRewriteWhoseEditsChangeNothing(): Promise<void> {
  // A snapshot check fails on any change, so it would fail a real rewrite; an unchanged rewrite lets it through.
  const input = buildGateExam({ overrides: { inspectCase: inspectUnchangedRewrite }, rows: { snapshot: CATCHES_BUG } });
  const examined = await runGateExam(input);

  assert.notEqual(examined.entry.settled_by, 'script', 'an exam whose rewrite changes nothing settled a snapshot check');
}

type ReadCoinInput = Readonly<{ flip: number }>;

/** A fixed, evenly spread sequence of coin flips, so the test gives the same count on every run. */
function readCoin({ flip }: ReadCoinInput): CheckRun['result'] {
  const wave = Math.sin(flip + 1) * NOISE_SCALE;
  const noise = Math.abs(wave) % 1;

  if (noise < HALF) {
    return 'holds';
  }

  return 'violated';
}

/** Input of `runChecks`: the input of the gate's `RunClauseChecks` port. */
type RunChecksInput = RunClauseChecksInput;

/** Examine the standard exam `TRIALS` times with a check that answers each run by the next coin flip. */
async function runCoinFlipExams(): Promise<readonly Examined[]> {
  const input = buildGateExam({ rows: { coin: CATCHES_BUG } });
  let flip = 0;

  async function runChecks({ checks }: RunChecksInput): Promise<readonly CheckRun[]> {
    const runs = checks.map((check): CheckRun => {
      flip += 1;

      return { clause: CLAUSE, exit: 0, findings: [], ms: 1, output: '', result: readCoin({ flip }), run: check.run };
    });

    return await Promise.resolve(runs);
  }

  const trials = Array.from({ length: TRIALS }).keys();
  const all = Effect.forEach(trials, () => Effect.promise(async () => await runGateExam({ ...input, runChecks })), { concurrency: 1 });

  return await Effect.runPromise(all);
}

async function checkCheckThatAnswersByCoin(): Promise<void> {
  const outcomes = await runCoinFlipExams();
  const lucky = outcomes.filter((examined) => examined.entry.settled_by === 'script').length;
  const message = `a coin-flip check was settled by script in ${lucky.toString()} of ${TRIALS.toString()} exams`;

  assert.ok(lucky <= MAX_LUCKY_PASSES, message);
}

async function checkReceiptListsEveryCheckFile(context: TestContext): Promise<void> {
  const files = {
    '.contracts/refunds/assets/checks/cap.sh': '. "$(dirname "$0")/helper.sh"\ncheck_cap\n',
    '.contracts/refunds/assets/checks/helper.sh': 'check_cap() { exit 0; }\n',
  };

  const { root } = await makeNestedProject({ context, files, outside: {} });
  const check = { files: {}, run: ['/bin/sh', '{assets}/checks/cap.sh', 'cap'] };
  const input = buildGateExam({ overrides: { checks: [check], root }, rows: { cap: CATCHES_BUG } });
  const examined = await runGateExam(input);
  const listed = examined.entry.checks.map((entry) => Object.keys(entry.files).toSorted());

  assert.equal(examined.entry.settled_by, 'script');
  assert.deepEqual(listed, [['checks/cap.sh', 'checks/helper.sh']], 'a listed check whose files leave out what it runs never goes stale');
}

void describe('gate rules', () => {
  // Clause (gate): A script or a reading is examined three times on every case and must give the expected answer each time.
  // Clause (gate): A keeper's verdict on a clause counts only after the keeper passes an exam on that clause.
  void it('a reading that copies the expected answer from the case it is handed does not pass', async () => await checkReadingThatCopiesExpectedAnswer());
  // Clause (gate): An exam has at least one case that must hold, one bug that must be violated and one equivalent rewrite that must hold.
  void it('a rewrite whose edits change nothing does not count as the rewrite of the exam', async () => await checkRewriteWhoseEditsChangeNothing());
  // Clause (gate): A clause is settled by script only when its listed checks alone give the expected answer on every case.
  // Clause (clause-state): A failing check makes its clause `violated`, with no second opinion.
  void it('a check that answers by coin flip is not settled by script more than rarely', async () => await checkCheckThatAnswersByCoin());
  // Clause (contract-format): `receipt.json` records, for each clause, its checks, its exam result and what settles it.
  // "`files` maps each file the check needs, relative to `assets/`, to its hash."
  void it('the receipt lists every check file, whatever the keeper claimed in files', async (context) => await checkReceiptListsEveryCheckFile(context));
});
