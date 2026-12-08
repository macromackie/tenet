/** Interactive `tenet review` prompt loop on a terminal, reading one key per open question. */
import { Function as Fn, Option } from 'effect';
import {
  type Change,
  type QuestionReport,
  renderQuestion,
  type Report,
  type Terminal,
} from '../report/index.mts';
import type { EngineOperations } from './operations.mts';
import { INTERRUPT_KEY, type KeyReader, type TextWriter } from './output.mts';

const SKIP_KEY = 's';
const WHITESPACE_PATTERN = /^\p{White_Space}$/v;

/** Prompt stream, key reader, and terminal settings used by an interactive review walk. */
type ReviewWalkIo = Readonly<{
  keys: KeyReader;
  prompt: TextWriter;
  terminal: Terminal;
}>;

/** Input of `walkReview`. */
type WalkReviewInput = Readonly<{
  only: Option.Option<string>;
  operations: EngineOperations;
  signal: AbortSignal;
  walk: ReviewWalkIo;
}>;

/** Outcome of one interactive review walk. */
type WalkOutcome = Readonly<{
  isInterrupted: boolean;
  report: Report;
}>;

type Choice =
  | Readonly<{ key: string; kind: 'answer' }>
  | Readonly<{ kind: 'interrupt' }>
  | Readonly<{ kind: 'skip' }>
  | Readonly<{ kind: 'stop' }>;

type ReadVisibleKeyInput = Readonly<{ keys: KeyReader }>;

type ClassifyKeyInput = Readonly<{
  key: Option.Option<string>;
  keysList: string;
  offered: readonly string[];
  prompt: TextWriter;
}>;

type ClassifyPrintableInput = Readonly<{
  keysList: string;
  offered: readonly string[];
  pressed: string;
  prompt: TextWriter;
}>;

type ReadChoiceLoopInput = Readonly<{
  askedId: string;
  keysList: string;
  offered: readonly string[];
  position: string;
  walk: ReviewWalkIo;
}>;

type ReadChoiceInput = Readonly<{
  asked: QuestionReport;
  position: string;
  walk: ReviewWalkIo;
}>;

type FinishWalkInput = Readonly<{
  answered: Option.Option<Report>;
  changes: readonly Change[];
  listed: Report;
}>;

type FilterShownInput = Readonly<{
  listed: Report;
  only: Option.Option<string>;
}>;

type PromptOneInput = Readonly<{
  asked: QuestionReport;
  index: number;
  shown: Report;
  walk: ReviewWalkIo;
}>;

type AdvanceWalkInput = Readonly<{
  answered: Option.Option<Report>;
  changes: readonly Change[];
  index: number;
  listed: Report;
  operations: EngineOperations;
  shown: Report;
  signal: AbortSignal;
  walk: ReviewWalkIo;
}>;

type WalkAdvance =
  | Readonly<{ kind: 'continue'; next: AdvanceWalkInput }>
  | Readonly<{ kind: 'done'; outcome: WalkOutcome }>;

type HandleChoiceInput = Readonly<{
  askedId: string;
  choice: Choice;
  state: AdvanceWalkInput;
}>;

type HandleAnswerInput = Readonly<{
  askedId: string;
  key: string;
  state: AdvanceWalkInput;
}>;

function finishWalk({ answered, changes, listed }: FinishWalkInput): Report {
  const updated = Option.map(answered, (last) => ({ ...last, changes }));

  return Option.getOrElse(updated, () => listed);
}

function filterShownQuestions({ listed, only }: FilterShownInput): Report {
  const questions = listed.questions.filter(
    (asked) => Option.isNone(only) || asked.id === only.value,
  );

  return { ...listed, next: [], questions };
}

async function readVisibleKey({ keys }: ReadVisibleKeyInput): Promise<Option.Option<string>> {
  const key = await keys.readKey();

  if (Option.isNone(key) || !WHITESPACE_PATTERN.test(key.value)) {
    return key;
  }

  return await readVisibleKey({ keys });
}

function classifyPrintableKey({ keysList, offered, pressed, prompt }: ClassifyPrintableInput): Option.Option<Choice> {
  prompt.write(`${pressed}\n`);

  if (pressed === SKIP_KEY) {
    return Option.some({ kind: 'skip' });
  }

  if (offered.includes(pressed)) {
    return Option.some({ key: pressed, kind: 'answer' });
  }

  prompt.write(`  Press one of ${keysList}.\n`);

  return Option.none();
}

function classifyPressedKey({ key, keysList, offered, prompt }: ClassifyKeyInput): Option.Option<Choice> {
  if (Option.isNone(key)) {
    prompt.write('\n');

    return Option.some({ kind: 'stop' });
  }

  if (key.value === INTERRUPT_KEY) {
    prompt.write('\n');

    return Option.some({ kind: 'interrupt' });
  }

  return classifyPrintableKey({ keysList, offered, pressed: key.value, prompt });
}

async function readChoiceLoop({
  askedId,
  keysList,
  offered,
  position,
  walk,
}: ReadChoiceLoopInput): Promise<Choice> {
  walk.prompt.write(`${position}   ${askedId}   ${keysList}: `);

  const key = await readVisibleKey({ keys: walk.keys });
  const classified = classifyPressedKey({ key, keysList, offered, prompt: walk.prompt });

  if (Option.isSome(classified)) {
    return classified.value;
  }

  return await readChoiceLoop({ askedId, keysList, offered, position, walk });
}

async function readChoice({ asked, position, walk }: ReadChoiceInput): Promise<Choice> {
  const offered = [...asked.options.map((option) => option.key), SKIP_KEY];
  const keysList = offered.join(', ');

  return await readChoiceLoop({ askedId: asked.id, keysList, offered, position, walk });
}

async function promptQuestion({ asked, index, shown, walk }: PromptOneInput): Promise<Choice> {
  const card = renderQuestion({ index, report: shown, terminal: walk.terminal });

  if (Option.isSome(card)) {
    walk.prompt.write(card.value);
  }

  const position = `${String(index + 1)} of ${String(shown.questions.length)}`;

  return await readChoice({ asked, position, walk });
}

async function handleAnswerChoice({ askedId, key, state }: HandleAnswerInput): Promise<WalkAdvance> {
  const report = await state.operations.answer({ key, question: askedId, signal: state.signal, sink: Fn.constVoid });

  if (report.failure !== undefined) {
    return { kind: 'done', outcome: { isInterrupted: false, report } };
  }

  const changes = [...state.changes, ...report.changes];
  const answered = Option.some(report);

  if (state.signal.aborted) {
    const finalReport = finishWalk({ answered, changes, listed: state.listed });

    return { kind: 'done', outcome: { isInterrupted: true, report: finalReport } };
  }

  return { kind: 'continue', next: { ...state, answered, changes, index: state.index + 1 } };
}

async function handleChoice({ askedId, choice, state }: HandleChoiceInput): Promise<WalkAdvance> {
  if (choice.kind === 'stop') {
    return { kind: 'done', outcome: { isInterrupted: false, report: finishWalk(state) } };
  }

  if (choice.kind === 'interrupt') {
    return { kind: 'done', outcome: { isInterrupted: true, report: finishWalk(state) } };
  }

  if (choice.kind === 'skip') {
    return { kind: 'continue', next: { ...state, index: state.index + 1 } };
  }

  return await handleAnswerChoice({ askedId, key: choice.key, state });
}

async function advanceWalk(input: AdvanceWalkInput): Promise<WalkOutcome> {
  const asked = input.shown.questions[input.index];

  if (asked === undefined) {
    return { isInterrupted: false, report: finishWalk(input) };
  }

  const choice = await promptQuestion({ asked, index: input.index, shown: input.shown, walk: input.walk });
  const advance = await handleChoice({ askedId: asked.id, choice, state: input });

  if (advance.kind === 'done') {
    return advance.outcome;
  }

  return await advanceWalk(advance.next);
}

/** Walks open questions (or only `only`) on a terminal, answering each with one key. */
export async function walkReview({ only, operations, signal, walk }: WalkReviewInput): Promise<WalkOutcome> {
  const listed = await operations.listQuestions();

  if (listed.failure !== undefined) {
    return { isInterrupted: false, report: listed };
  }

  const shown = filterShownQuestions({ listed, only });
  const answered = Option.none<Report>();

  return await advanceWalk({
    answered,
    changes: [],
    index: 0,
    listed,
    operations,
    shown,
    signal,
    walk,
  });
}
