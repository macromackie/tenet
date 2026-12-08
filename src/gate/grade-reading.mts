/**
 * The reading exam: cases are checked in order, with round-1 fail-fast per case. Only a case that passes round 1 runs
 * its remaining confirmation repeats in parallel (cancelling sibling repeats on a wrong answer), and the first failed
 * case stops the exam immediately without touching later cases.
 */

import { Effect, Option } from 'effect';
import { buildBlindCase, type Contract, type ExamResult, type Reason, type State } from '../protocol/index.mts';
import { EXAM_REPEATS } from './constants.mts';
import { isExpectedAnswer } from './is-expected-answer.mts';
import { readCutReason } from './read-cut-reason.mts';
import type { Attempt, Read, ScriptAnswer } from './types.mts';

/** Confirmation repeats after round 1 passes. */
const CONFIRM_REPEATS = EXAM_REPEATS - 1;

/** One answer of one reading, and why the reading was cut short when it was. */
type Answer = { readonly cut: Option.Option<Reason>; readonly state: State };

/** One graded case, and why it failed only because a reading was cut short, when it did. */
type Graded = { readonly cut: Option.Option<Reason>; readonly result: ExamResult };

/** A case that no reading was asked about. */
const NOT_READ = { cut: Option.none(), state: 'unverified' } as const satisfies Answer;

/** Input of `gradeReading`. */
type GradeReadingInput = {
  readonly answers: readonly ScriptAnswer[];
  readonly clause: string;
  readonly contract: Contract;
  readonly read: Read;
  readonly root: string;
};

/**
 * Input of `gradeCase`. `signal` cancels sibling confirmation readings once a repeat gives a wrong answer.
 */
type GradeCaseInput = {
  readonly answer: ScriptAnswer;
  readonly clause: string;
  readonly contract: Contract;
  readonly onWrong: () => void;
  readonly read: Read;
  readonly root: string;
  readonly signal: AbortSignal;
};

/** Input of `readOnce`: the fields it reads of `GradeCaseInput`. */
type ReadOnceInput = Omit<GradeCaseInput, 'onWrong'>;

/**
 * One reading of one case, which sees only what the case changes. A reading that says nothing leaves it `unverified`,
 * and one cut short says why.
 */
async function readOnce({ answer, clause, contract, read, root, signal }: ReadOnceInput): Promise<Answer> {
  const blind = buildBlindCase({ case: answer.case });
  const decisions = await read({ clauses: [clause], contract, signal, tree: { case: blind, root } });
  const found = decisions.find((decision) => decision.clause === clause);
  const own = Option.fromNullishOr(found);
  const answered = Option.map(own, (decision): Answer => ({ cut: readCutReason({ decision }), state: decision.state }));

  return Option.getOrElse(answered, () => NOT_READ);
}

/** One reading, which reports a wrong answer the moment it comes. A reading cancelled before it starts is not read. */
async function readWatched(input: GradeCaseInput): Promise<Answer> {
  if (input.signal.aborted) {
    return NOT_READ;
  }

  const answered = await readOnce(input);

  if (answered.state !== input.answer.case.expected) {
    input.onWrong();
  }

  return answered;
}

/** Input of `readCaseCut`. */
type ReadCaseCutInput = { readonly answers: readonly Answer[]; readonly expected: State };

/** Why the case failed only because readings were cut short: every wrong answer came from one, and one did. */
function readCaseCut({ answers, expected }: ReadCaseCutInput): Option.Option<Reason> {
  const wrong = answers.filter((answered) => answered.state !== expected);
  const cuts = wrong.flatMap((answered) => Option.toArray(answered.cut));

  if (wrong.length === 0 || cuts.length < wrong.length) {
    return Option.none();
  }

  return Option.fromUndefinedOr(cuts[0]);
}

/** Input of `gradeByScript`. */
type GradeByScriptInput = Pick<GradeCaseInput, 'answer'>;

/** The answer of listed checks that failed every time. */
function gradeByScript({ answer }: GradeByScriptInput): Graded {
  const { expected, name } = answer.case;
  const scripted: ExamResult = { by: 'script', case: name, expected, got: answer.states };

  return { cut: Option.none(), result: scripted };
}

/** Input of `buildReadingGraded`. */
type BuildReadingGradedInput = { readonly answer: ScriptAnswer; readonly readings: readonly Answer[] };

/** Grades one case from its collected reading answers. */
function buildReadingGraded({ answer, readings }: BuildReadingGradedInput): Graded {
  const { expected, name } = answer.case;
  const got = readings.map((answered) => answered.state);

  return { cut: readCaseCut({ answers: readings, expected }), result: { by: 'reading', case: name, expected, got } };
}

/** Input of `runConfirmationRepeats`. */
type RunConfirmationRepeatsInput = Omit<GradeCaseInput, 'onWrong' | 'signal'>;

/** Runs the remaining confirmation repeats in parallel, aborting siblings as soon as one repeat fails. */
async function runConfirmationRepeats(input: RunConfirmationRepeatsInput): Promise<readonly Answer[]> {
  const controllers = Array.from({ length: CONFIRM_REPEATS }, () => new AbortController());

  async function runOne(index: number): Promise<Answer> {
    function cancelLater(): void {
      for (const later of controllers.slice(index + 1)) {
        later.abort();
      }
    }

    const controller = controllers.at(index) ?? new AbortController();

    return await readWatched({ ...input, onWrong: cancelLater, signal: controller.signal });
  }

  const indices = [...Array.from({ length: CONFIRM_REPEATS }).keys()];
  const asking = Effect.forEach(indices, (index) => Effect.promise(async () => await runOne(index)), { concurrency: CONFIRM_REPEATS });

  return await Effect.runPromise(asking);
}

/** Input of `gradeOneCase`. */
type GradeOneCaseInput = Omit<GradeCaseInput, 'onWrong' | 'signal'>;

function ignoreWrong(): void {
  // Round 1 runs one reading on its own, so there is no sibling repeat to cancel.
}

/**
 * Listed checks that failed every time answer the case without reading. Otherwise round 1 runs once; if round 1 fails,
 * the case stops immediately without spending confirmation repeats. Passing round 1 runs the remaining repeats.
 */
async function gradeOneCase(input: GradeOneCaseInput): Promise<Graded> {
  const { answer } = input;

  if (answer.states.length > 0 && answer.states.every((state) => state === 'violated')) {
    return gradeByScript({ answer });
  }

  const controller = new AbortController();
  const first = await readWatched({ ...input, onWrong: ignoreWrong, signal: controller.signal });

  if (first.state !== answer.case.expected) {
    return buildReadingGraded({ answer, readings: [first] });
  }

  const more = await runConfirmationRepeats(input);

  return buildReadingGraded({ answer, readings: [first, ...more] });
}

/**
 * Examines cases in order with round-1 fail-fast per case, stopping at the first case that does not give the expected
 * answer every time. Passing clauses are still verified `EXAM_REPEATS` times on every case.
 */
export async function gradeReading({ answers, ...rest }: GradeReadingInput): Promise<Attempt> {
  const results: ExamResult[] = [];

  for (const answer of answers) {
    // oxlint-disable-next-line no-await-in-loop -- Cases run in order so a round-1 miss never spawns later cases.
    const graded = await gradeOneCase({ ...rest, answer });

    results.push(graded.result);

    if (!isExpectedAnswer({ result: graded.result })) {
      return { cut: graded.cut, hasPassed: false, results };
    }
  }

  return { cut: Option.none(), hasPassed: true, results };
}
