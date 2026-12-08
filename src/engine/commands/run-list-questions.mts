/** `tenet review` (no answer): lists every open question across the project. */
import { Result } from 'effect';
import type { Next, QuestionReport, Report } from '../../report/index.mts';
import { buildStep } from '../build-step.mts';
import { listOpenQuestions } from '../close/index.mts';
import { buildContextReport, type ProjectContext } from '../context/index.mts';
import { buildDocumentFailure } from '../failure/index.mts';

/** Input of `runListQuestionsCommand`. */
type RunListQuestionsInput = Readonly<{ context: ProjectContext }>;

type BuildNextInput = Readonly<{ baseNext: readonly Next[]; open: readonly QuestionReport[] }>;
type BaseOnlyInput = Readonly<{ base: Report }>;

function buildReviewNext({ baseNext, open }: BuildNextInput): readonly Next[] {
  const firstQuestion = open[0];
  const firstOption = firstQuestion?.options[0];

  if (firstQuestion === undefined || firstOption === undefined) {
    return baseNext;
  }

  const step = buildStep({
    command: `tenet review ${firstQuestion.id} ${firstOption.key}`,
    why: 'Answer one without a prompt.',
  });

  return [...baseNext, step];
}

function collectNotices({ base }: BaseOnlyInput): readonly string[] {
  if (base.failure === undefined) {
    return [...base.notices];
  }

  return [...base.notices, base.failure.message];
}

/** Runs `tenet review` with no answer: lists all open questions across the project. */
export async function runListQuestionsCommand({ context }: RunListQuestionsInput): Promise<Report> {
  const base = buildContextReport({ command: 'review', context });
  const openResult = await listOpenQuestions({ contracts: context.loaded.contracts, root: context.project.root });

  if (Result.isFailure(openResult)) {
    const failure = buildDocumentFailure({ problem: openResult.failure });
    const notices = collectNotices({ base });

    return { ...base, failure, notices };
  }

  const open = openResult.success;
  const next = buildReviewNext({ baseNext: base.next, open });

  return { ...base, next, questions: open, summary: { ...base.summary, questions: open.length } };
}
