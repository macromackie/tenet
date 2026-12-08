/** Builds the `review-question` screen report fixture. */
import { createSummary, type Report } from 'tenet/report';
import { buildQuestion, buildReport } from '../builders/index.mts';

/** Builds the `review-question` golden report matching `screens::work::review_question`. */
export function buildReviewQuestion(): Report {
  const first = buildQuestion({
    contract: 'api-export',
    detail: 'Nothing in the docs or tests says which is intended.',
    id: 'q-3fa9c1d2',
    path: 'packages/api/src/export.ts',
    text: 'export() used to return [] for an empty input. It now throws EmptyInput.',
  });

  const second = buildQuestion({
    askedBy: 'lead',
    contract: 'refunds',
    id: 'q-7d01e9aa',
    kind: 'new_clause',
    text: 'Should a refund of a disputed charge wait for the dispute to close?',
  });

  const third = buildQuestion({
    contract: 'importer',
    id: 'q-c2b84f10',
    line: 88,
    path: 'packages/importer/src/parse.ts',
    text: 'parseRow() now trims spaces in quoted fields.',
  });

  return {
    ...buildReport({ command: 'review', contracts: 3 }),
    next: [{ command: 'tenet review q-3fa9c1d2 y', why: 'Answer one without a prompt.' }],
    questions: [first, second, third],
    summary: { ...createSummary(), questions: 3 },
  };
}
