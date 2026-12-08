/** Choosing the next-command hints shown on the home screen. */
import { Option } from 'effect';
import type { Next } from '../../report/index.mts';
import { buildStep } from '../build-step.mts';
import { chooseForm } from '../choose-form.mts';
import { countItems } from '../count-items.mts';

/** Input of `buildHomeNext`. */
type BuildHomeNextInput = Readonly<{
  contracts: number;
  questions: number;
  unexamined: number;
  violated: readonly string[];
}>;

type ViolatedNamesInput = Readonly<{ violated: readonly string[] }>;
type UnexaminedCountInput = Readonly<{ unexamined: number }>;
type QuestionsCountInput = Readonly<{ questions: number }>;

function pickViolatedCommand({ violated }: ViolatedNamesInput): string {
  const first = violated[0];

  if (violated.length === 1 && first !== undefined) {
    return `tenet fix ${first}`;
  }

  return 'tenet fix';
}

function buildViolatedHomeStep({ violated }: ViolatedNamesInput): Option.Option<Next> {
  if (violated.length === 0) {
    return Option.none();
  }

  const command = pickViolatedCommand({ violated });
  const noun = countItems({ noun: 'contract', number: violated.length });
  const verb = chooseForm({ many: 'are', number: violated.length, one: 'is' });
  const step = buildStep({ command, why: `${noun} ${verb} violated.` });

  return Option.some(step);
}

function buildUnexaminedStep({ unexamined }: UnexaminedCountInput): Option.Option<Next> {
  if (unexamined === 0) {
    return Option.none();
  }

  const noun = countItems({ noun: 'clause', number: unexamined });
  const verb = chooseForm({ many: 'need', number: unexamined, one: 'needs' });
  const step = buildStep({ command: 'tenet scan', why: `${noun} ${verb} a passed exam.` });

  return Option.some(step);
}

function buildQuestionsStep({ questions }: QuestionsCountInput): Option.Option<Next> {
  if (questions <= 0) {
    return Option.none();
  }

  const phrase = `${countItems({ noun: 'question', number: questions })} ${chooseForm({ many: 'need', number: questions, one: 'needs' })} you.`;

  return Option.some({ command: 'tenet review', why: phrase });
}

type ActiveStepsInput = Readonly<{
  questions: number;
  unexamined: number;
  violated: readonly string[];
}>;

function collectActiveSteps({ questions, unexamined, violated }: ActiveStepsInput): readonly Next[] {
  const violatedStep = buildViolatedHomeStep({ violated });
  const unexaminedStep = buildUnexaminedStep({ unexamined });
  const questionsStep = buildQuestionsStep({ questions });

  return [...Option.toArray(violatedStep), ...Option.toArray(unexaminedStep), ...Option.toArray(questionsStep)];
}

/** Builds the ordered next-command suggestions for the `tenet` home report. */
export function buildHomeNext({ contracts, questions, unexamined, violated }: BuildHomeNextInput): readonly Next[] {
  if (contracts === 0) {
    const emptyStep = buildStep({ command: 'tenet scan', why: 'Nothing is under contract yet.' });

    return [emptyStep];
  }

  const steps = collectActiveSteps({ questions, unexamined, violated });

  if (steps.length === 0) {
    const checkStep = buildStep({ command: 'tenet check', why: 'Check the code you changed.' });

    return [checkStep];
  }

  return steps;
}
