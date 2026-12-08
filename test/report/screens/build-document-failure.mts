/** Builds the `failure-document` screen report fixture. */
import type { Report } from 'tenet/report';
import { buildReport } from '../builders/index.mts';

/** Builds the `failure-document` golden report matching `screens::failure::build_document_failure`. */
export function buildDocumentFailure(): Report {
  return {
    ...buildReport({ command: 'check', contracts: 9 }),
    failure: {
      code: 'document',
      document: {
        column: 1,
        label: 'did you mean `governs`?',
        line: 4,
        path: 'packages/api/.contracts/api-timeouts/CONTRACT.md',
      },
      help: 'Fix the file, then run the command again.',
      message: 'Unknown key `govern` in the frontmatter.',
    },
  };
}
