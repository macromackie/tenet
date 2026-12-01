/** The reading exam: every case of a clause read at once, and the first failed case in order ends the exam. */

import { Effect, Option } from 'effect';
import { buildBlindCase, type Contract, type ExamResult, type Reason, type State } from '../protocol/index.mts';
import { EXAM_REPEATS } from './constants.mts';
import { isExpectedAnswer } from './is-expected-answer.mts';
import { readCutReason } from './read-cut-reason.mts';
import type { Attempt, Read, ScriptAnswer } from './types.mts';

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
 * Input of `gradeCase`. `signal` cancels the case's readings once an earlier case has failed. `onWrong` is called as
 * soon as one reading gives an answer other than the expected one, so later cases can be cancelled.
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

/** One reading, which reports a wrong answer the moment it comes. A case cancelled before it starts is not read. */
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

/** Input of `gradeByScript`: the fields it reads of `GradeCaseInput`. */
type GradeByScriptInput = Pick<GradeCaseInput, 'answer' | 'onWrong'>;

/** The answer of listed checks that failed every time. A wrong one is reported at once. */
function gradeByScript({ answer, onWrong }: GradeByScriptInput): Graded {
  const { expected, name } = answer.case;
  const scripted: ExamResult = { by: 'script', case: name, expected, got: answer.states };

  if (!isExpectedAnswer({ result: scripted })) {
    onWrong();
  }

  return { cut: Option.none(), result: scripted };
}

/**
 * Listed checks that failed every time answer the case, and a wrong scripted answer is reported at once. Otherwise the
 * reading is asked three times at once, each a separate model call started in order, and every answer is kept in that
 * order.
 */
async function gradeCase(input: GradeCaseInput): Promise<Graded> {
  const { answer } = input;
  const { expected, name } = answer.case;

  if (answer.states.every((state) => state === 'violated')) {
    return gradeByScript(input);
  }

  const repeats = [...Array.from({ length: EXAM_REPEATS }).keys()];
  const asking = Effect.forEach(repeats, () => Effect.promise(async () => await readWatched(input)), { concurrency: EXAM_REPEATS });
  const answers = await Effect.runPromise(asking);
  const got = answers.map((answered) => answered.state);

  return { cut: readCaseCut({ answers, expected }), result: { by: 'reading', case: name, expected, got } };
}

/** Input of `readUntilFailure`. */
type ReadUntilFailureInput = { readonly graded: readonly Graded[] };

/**
 * The results up to and including the first case that did not give the expected answer every time, and why that case
 * failed when a cut-short reading alone failed it.
 */
function readUntilFailure({ graded }: ReadUntilFailureInput): Attempt {
  const results = graded.map((each) => each.result);
  const failedAt = results.findIndex((result) => !isExpectedAnswer({ result }));
  const failed = graded.at(failedAt);

  if (failedAt === -1 || failed === undefined) {
    return { cut: Option.none(), hasPassed: true, results };
  }

  return { cut: failed.cut, hasPassed: false, results: results.slice(0, failedAt + 1) };
}

/**
 * Examines the reading on every case at once. A case is cancelled as soon as an earlier case is sure to fail, so no
 * reading is spent after the exam is lost; a cancelled case lies after the first failed case and is never counted. The
 * result is the one a case-by-case exam gives: every case up to the first failed one, in order. The reading passes when
 * every case gave the expected answer every time.
 */
export async function gradeReading({ answers, ...rest }: GradeReadingInput): Promise<Attempt> {
  const cases = answers.map((answer) => ({ answer, controller: new AbortController() }));

  async function gradeOne([index, { answer, controller }]: readonly [number, (typeof cases)[number]]): Promise<Graded> {
    function cancelLater(): void {
      for (const later of cases.slice(index + 1)) {
        later.controller.abort();
      }
    }

    return await gradeCase({ ...rest, answer, onWrong: cancelLater, signal: controller.signal });
  }

  const numbered = [...cases.entries()];
  const grading = Effect.forEach(numbered, (entry) => Effect.promise(async () => await gradeOne(entry)), { concurrency: numbered.length });
  const graded = await Effect.runPromise(grading);

  return readUntilFailure({ graded });
}
