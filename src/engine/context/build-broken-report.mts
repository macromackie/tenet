/** Building a `document` failure report for a broken project. */
import type { Command, Report } from '../../report/index.mts';
import { buildDocumentFailure } from '../failure/index.mts';
import { buildEmptyReport } from './build-empty-report.mts';
import type { BrokenContext } from './types.mts';

/** Input of `buildBrokenReport`. */
type BuildBrokenReportInput = Readonly<{ broken: BrokenContext; command: Command }>;

/** Creates the `document` failure report for a broken project. */
export function buildBrokenReport({ broken, command }: BuildBrokenReportInput): Report {
  const base = buildEmptyReport({ command, root: broken.root });
  const failure = buildDocumentFailure({ problem: broken.problem });

  return { ...base, failure };
}
