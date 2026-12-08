/**
 * The reading exam: every case of a clause runs in parallel with all repeats queued in case order, bounded by the
 * model concurrency limiter. The first wrong answer cancels later repeats of the same case and every later case at
 * once, returning the exact case-by-case result up to the first failed case.
 */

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
type GradeReadingInput = Readonly<{
  answers: readonly ScriptAnswer[];
  clause: string;
  contract: Contract;
  read: Read;
  root: string;
}>;

/** Input of `gradeCase`. `signal` cancels the case once an earlier case fails; `onWrong` cancels later cases. */
type GradeCaseInput = Omit<GradeReadingInput, 'answers'> &
  Readonly<{ answer: ScriptAnswer; onWrong: () => void; signal: AbortSignal }>;

type ReadOnceInput = Omit<GradeCaseInput, 'onWrong'>;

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

type ReadCaseCutInput = Readonly<{ answers: readonly Answer[]; expected: State }>;

/** Why the case failed only because readings were cut short: every wrong answer came from one, and one did. */
function readCaseCut({ answers, expected }: ReadCaseCutInput): Option.Option<Reason> {
  const wrong = answers.filter((answered) => answered.state !== expected);
  const cuts = wrong.flatMap((answered) => Option.toArray(answered.cut));

  if (wrong.length === 0 || cuts.length < wrong.length) {
    return Option.none();
  }

  return Option.fromUndefinedOr(cuts[0]);
}

type GradeByScriptInput = Pick<GradeCaseInput, 'answer' | 'onWrong'>;

/** The answer of listed checks that failed every time. A wrong one cancels later cases at once. */
function gradeByScript({ answer, onWrong }: GradeByScriptInput): Graded {
  const { expected, name } = answer.case;
  const scripted: ExamResult = { by: 'script', case: name, expected, got: answer.states };

  if (!isExpectedAnswer({ result: scripted })) {
    onWrong();
  }

  return { cut: Option.none(), result: scripted };
}

type AbortControllersInput = Readonly<{ controllers: readonly AbortController[]; fromIndex: number }>;

function abortControllers({ controllers, fromIndex }: AbortControllersInput): void {
  for (const controller of controllers.slice(fromIndex)) {
    controller.abort();
  }
}

type RunCaseRepeatsInput = GradeCaseInput;

/** Runs `EXAM_REPEATS` readings of one case in parallel, aborting later sibling repeats and later cases on a miss. */
async function runCaseRepeats(input: RunCaseRepeatsInput): Promise<readonly Answer[]> {
  const repeatControllers = Array.from({ length: EXAM_REPEATS }, () => new AbortController());
  const indices = [...Array.from({ length: EXAM_REPEATS }).keys()];

  async function runOne(repeatIndex: number): Promise<Answer> {
    function handleWrong(): void {
      abortControllers({ controllers: repeatControllers, fromIndex: repeatIndex + 1 });
      input.onWrong();
    }

    const repeatController = repeatControllers.at(repeatIndex) ?? new AbortController();
    const signal = AbortSignal.any([input.signal, repeatController.signal]);

    return await readWatched({ ...input, onWrong: handleWrong, signal });
  }

  const asking = Effect.forEach(indices, (repeatIndex) => Effect.promise(async () => await runOne(repeatIndex)), {
    concurrency: EXAM_REPEATS,
  });

  return await Effect.runPromise(asking);
}

/**
 * Listed checks that failed every time answer the case without reading. Otherwise all `EXAM_REPEATS` readings start in
 * order and run concurrently, keeping every answer in order and cancelling later repeats and cases on a wrong answer.
 */
async function gradeCase(input: GradeCaseInput): Promise<Graded> {
  const { answer } = input;
  const { expected, name } = answer.case;

  if (answer.states.length > 0 && answer.states.every((state) => state === 'violated')) {
    return gradeByScript(input);
  }

  const answers = await runCaseRepeats(input);
  const got = answers.map((answered) => answered.state);

  return { cut: readCaseCut({ answers, expected }), result: { by: 'reading', case: name, expected, got } };
}

type ReadUntilFailureInput = Readonly<{ graded: readonly Graded[] }>;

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
 * Examines the reading on every case concurrently. A wrong answer cancels later repeats of the same case and every
 * later case at once; a cancelled case lies after the first failed case and is never counted. The result matches a
 * case-by-case exam in order up to the first failure, and passing clauses are verified `EXAM_REPEATS` times per case.
 */
export async function gradeReading({ answers, ...rest }: GradeReadingInput): Promise<Attempt> {
  const controllers = Array.from({ length: answers.length }, () => new AbortController());
  const numbered = [...answers.entries()];

  async function gradeOne([index, answer]: readonly [number, ScriptAnswer]): Promise<Graded> {
    function cancelLater(): void {
      abortControllers({ controllers, fromIndex: index + 1 });
    }

    const controller = controllers.at(index) ?? new AbortController();

    return await gradeCase({ ...rest, answer, onWrong: cancelLater, signal: controller.signal });
  }

  const grading = Effect.forEach(numbered, (entry) => Effect.promise(async () => await gradeOne(entry)), {
    concurrency: numbered.length,
  });

  const graded = await Effect.runPromise(grading);

  return readUntilFailure({ graded });
}
