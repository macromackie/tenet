/** Builds a `review` report with open questions offering `y` and `n`. */
import { createSummary, type QuestionReport, type Report } from 'tenet/report';
import { buildBaseReport } from './build-base-report.mts';

/** Input of `buildQuestionsReport`. */
type BuildQuestionsReportInput = Readonly<{ ids: readonly string[] }>;

type BuildOneQuestionInput = Readonly<{ id: string }>;

function buildOneQuestion({ id }: BuildOneQuestionInput): QuestionReport {
  return {
    asked_by: 'keeper',
    contract: 'api',
    id,
    kind: 'behavior_change',
    options: [
      { effect: { do: 'fix' }, key: 'y', label: 'intended: update the clause' },
      { effect: { do: 'fix' }, key: 'n', label: 'not intended' },
    ],
    text: `Question ${id}.`,
  };
}

/** Creates a `review` report containing open questions with ids `ids`. */
export function buildQuestionsReport({ ids }: BuildQuestionsReportInput): Report {
  const base = buildBaseReport({ command: 'review' });
  const summaryBase = createSummary();
  const questions = ids.map((id) => buildOneQuestion({ id }));

  return {
    ...base,
    questions,
    summary: { ...summaryBase, questions: ids.length },
  };
}
