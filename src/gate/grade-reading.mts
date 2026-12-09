/**
 * The reading exam: screens Round 1 across cases first before launching confirmation repeats 2..N, preventing a
 * 15-way concurrent reading storm when Round 1 already fails. A wrong answer cancels later repeats of the same case
 * and every later case at once, preserving exact case-by-case equivalence up to the first failed case.
 */

import { Effect, Option } from 'effect';
import { buildBlindCase, type Contract, type ExamResult, type Reason, type State } from '../protocol/index.mts';
import { EXAM_REPEATS } from './constants.mts';
import { isExpectedAnswer } from './is-expected-answer.mts';
import { readCutReason } from './read-cut-reason.mts';
import type { Attempt, Read, ScriptAnswer } from './types.mts';

/** One answer of one reading, why it was cut short when it was, and whether abort skipped it before starting. */
type Answer = { readonly cut: Option.Option<Reason>; readonly state: State; readonly wasSkipped?: boolean };

/** One graded case, and why it failed only because a reading was cut short, when it did. */
type Graded = { readonly cut: Option.Option<Reason>; readonly result: ExamResult };

/** A reading skipped because an earlier repeat or case already failed. */
const SKIPPED = { cut: Option.none(), state: 'unverified', wasSkipped: true } as const satisfies Answer;

/** A reading that ran but omitted the clause from its decisions. */
const OMITTED = { cut: Option.none(), state: 'unverified' } as const satisfies Answer;

/** Number of confirmation repeats after Round 1 screening. */
const CONFIRM_REPEATS = Math.max(0, EXAM_REPEATS - 1);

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

type RoundOneOutcome =
  | Readonly<{ kind: 'reading'; first: Answer; isPassed: boolean }>
  | Readonly<{ kind: 'script'; graded: Graded; isPassed: boolean }>;

type RunRoundOneInput = GradeReadingInput;

type RunConfirmStageInput = Omit<GradeReadingInput, 'answers'> &
  Readonly<{ answers: readonly ScriptAnswer[]; confirmLimit: number; roundOne: readonly RoundOneOutcome[] }>;

type BuildTrailingInput = Readonly<{
  answers: readonly ScriptAnswer[];
  firstFailedAt: number;
  roundOne: readonly RoundOneOutcome[];
}>;

async function readOnce({ answer, clause, contract, read, root, signal }: ReadOnceInput): Promise<Answer> {
  const blind = buildBlindCase({ case: answer.case });
  const decisions = await read({ clauses: [clause], contract, signal, tree: { case: blind, root } });
  const found = decisions.find((decision) => decision.clause === clause);
  const own = Option.fromNullishOr(found);
  const answered = Option.map(own, (decision): Answer => ({ cut: readCutReason({ decision }), state: decision.state }));

  return Option.getOrElse(answered, () => OMITTED);
}

/** One reading, which reports a wrong answer the moment it comes. A reading cancelled before it starts is skipped. */
async function readWatched(input: GradeCaseInput): Promise<Answer> {
  if (input.signal.aborted) {
    return SKIPPED;
  }

  const answered = await readOnce(input);

  if (answered.state !== input.answer.case.expected) {
    input.onWrong();
  }

  return answered;
}

type ReadCaseCutInput = Readonly<{ answers: readonly Answer[]; expected: State }>;

/** Why the case failed only because readings were cut short: every non-skipped wrong answer came from one. */
function readCaseCut({ answers, expected }: ReadCaseCutInput): Option.Option<Reason> {
  const wrong = answers.filter((answered) => answered.wasSkipped !== true && answered.state !== expected);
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

/** Runs Round 1 screening for a single case (or reuses a script violation). */
async function runCaseRoundOne(input: GradeCaseInput): Promise<RoundOneOutcome> {
  const { answer } = input;

  if (answer.states.length > 0 && answer.states.every((state) => state === 'violated')) {
    const graded = gradeByScript(input);

    return { graded, isPassed: isExpectedAnswer({ result: graded.result }), kind: 'script' };
  }

  const first = await readWatched(input);

  return { first, isPassed: first.state === answer.case.expected, kind: 'reading' };
}

/** Runs confirmation repeats 2..N in parallel for one case that passed Round 1, aborting later repeats/cases on a miss. */
async function runConfirmRepeats(input: GradeCaseInput): Promise<readonly Answer[]> {
  if (CONFIRM_REPEATS === 0) {
    return [];
  }

  const repeatControllers = Array.from({ length: CONFIRM_REPEATS }, () => new AbortController());
  const indices = [...Array.from({ length: CONFIRM_REPEATS }).keys()];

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
    concurrency: CONFIRM_REPEATS,
  });

  return await Effect.runPromise(asking);
}

type BuildReadingGradedInput = Readonly<{ answer: ScriptAnswer; answers: readonly Answer[] }>;

function buildReadingGraded({ answer, answers }: BuildReadingGradedInput): Graded {
  const { expected, name } = answer.case;
  const got = answers.map((answered) => answered.state);

  return { cut: readCaseCut({ answers, expected }), result: { by: 'reading', case: name, expected, got } };
}

async function runRoundOne({ answers, ...rest }: RunRoundOneInput): Promise<readonly RoundOneOutcome[]> {
  const controllers = Array.from({ length: answers.length }, () => new AbortController());
  const numbered = [...answers.entries()];

  async function runOne([index, answer]: readonly [number, ScriptAnswer]): Promise<RoundOneOutcome> {
    function cancelLater(): void {
      abortControllers({ controllers, fromIndex: index + 1 });
    }

    const controller = controllers.at(index) ?? new AbortController();

    return await runCaseRoundOne({ ...rest, answer, onWrong: cancelLater, signal: controller.signal });
  }

  const screening = Effect.forEach(numbered, (entry) => Effect.promise(async () => await runOne(entry)), {
    concurrency: numbered.length,
  });

  return await Effect.runPromise(screening);
}

async function runConfirmStage({ answers, confirmLimit, roundOne, ...rest }: RunConfirmStageInput): Promise<readonly Graded[]> {
  if (confirmLimit === 0) {
    return [];
  }

  const controllers = Array.from({ length: confirmLimit }, () => new AbortController());
  const entries = [...answers.entries()].slice(0, confirmLimit);

  async function confirmOne([index, answer]: readonly [number, ScriptAnswer]): Promise<Graded> {
    const screened = roundOne.at(index);

    if (screened === undefined) {
      const missing = Array.from({ length: EXAM_REPEATS }, () => SKIPPED);

      return buildReadingGraded({ answer, answers: missing });
    }

    if (screened.kind === 'script') {
      return screened.graded;
    }

    function cancelLater(): void {
      abortControllers({ controllers, fromIndex: index + 1 });
    }

    const controller = controllers.at(index) ?? new AbortController();
    const restAnswers = await runConfirmRepeats({ ...rest, answer, onWrong: cancelLater, signal: controller.signal });

    return buildReadingGraded({ answer, answers: [screened.first, ...restAnswers] });
  }

  const confirming = Effect.forEach(entries, (entry) => Effect.promise(async () => await confirmOne(entry)), {
    concurrency: entries.length,
  });

  return await Effect.runPromise(confirming);
}

type BuildTrailingReadingInput = Readonly<{ answer: ScriptAnswer; first: Answer }>;

function buildTrailingReading({ answer, first }: BuildTrailingReadingInput): Graded {
  const unconfirmed = Array.from({ length: CONFIRM_REPEATS }, () => SKIPPED.state);
  const got = [first.state, ...unconfirmed];
  const cut = readCaseCut({ answers: [first], expected: answer.case.expected });

  return { cut, result: { by: 'reading', case: answer.case.name, expected: answer.case.expected, got } };
}

function buildTrailingFailed({ answers, firstFailedAt, roundOne }: BuildTrailingInput): readonly Graded[] {
  if (firstFailedAt === -1) {
    return [];
  }

  const failedOutcome = roundOne.at(firstFailedAt);
  const failedAnswer = answers.at(firstFailedAt);

  if (failedOutcome === undefined || failedAnswer === undefined) {
    return [];
  }

  if (failedOutcome.kind === 'script') {
    return [failedOutcome.graded];
  }

  return [buildTrailingReading({ answer: failedAnswer, first: failedOutcome.first })];
}

type ReadUntilFailureInput = Readonly<{ graded: readonly Graded[] }>;

/** The results up to and including the first case that did not give the expected answer every time. */
function readUntilFailure({ graded }: ReadUntilFailureInput): Attempt {
  const results = graded.map((each) => each.result);
  const failedAt = results.findIndex((result) => !isExpectedAnswer({ result }));
  const failed = graded.at(failedAt);

  if (failedAt === -1 || failed === undefined) {
    return { cut: Option.none(), hasPassed: true, results };
  }

  return { cut: failed.cut, hasPassed: false, results: results.slice(0, failedAt + 1) };
}

type ReadConfirmLimitInput = Readonly<{ firstFailedAt: number; total: number }>;

function readConfirmLimit({ firstFailedAt, total }: ReadConfirmLimitInput): number {
  if (firstFailedAt === -1) {
    return total;
  }

  return firstFailedAt;
}

/** Screens Round 1 across all cases first, confirming repeats 2..N only for cases before the first Round 1 miss. */
export async function gradeReading({ answers, ...rest }: GradeReadingInput): Promise<Attempt> {
  if (answers.length === 0) {
    return { cut: Option.none(), hasPassed: true, results: [] };
  }

  const roundOne = await runRoundOne({ answers, ...rest });
  const firstFailedAt = roundOne.findIndex((outcome) => !outcome.isPassed);
  const confirmLimit = readConfirmLimit({ firstFailedAt, total: answers.length });
  const confirmed = await runConfirmStage({ ...rest, answers, confirmLimit, roundOne });
  const trailing = buildTrailingFailed({ answers, firstFailedAt, roundOne });

  return readUntilFailure({ graded: [...confirmed, ...trailing] });
}
