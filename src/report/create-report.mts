/** Creates an empty `Report` for a command and project, matching Rust's `Report::new()`. */
import { createSummary } from './create-summary.mts';
import type { Command, Project, Report } from './model/index.mts';

/** Input of `createReport`. */
type CreateReportInput = { readonly command: Command; readonly project: Project };

/** Builds an empty `tenet.report/1` value with empty lists, absent optionals, and a zero summary. */
export function createReport({ command, project }: CreateReportInput): Report {
  return {
    changes: [],
    command,
    contracts: [],
    next: [],
    notices: [],
    pieces: [],
    project,
    questions: [],
    schema: 'tenet.report/1',
    summary: createSummary(),
  };
}
