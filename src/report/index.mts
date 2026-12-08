/** Unified `tenet.report/1` value, its schemas, exit code, and terminal, JSON, and pull-request renderers. */
export { cleanLine, cleanSource, splitLines } from './clean/index.mts';
export { createReport } from './create-report.mts';
export { createSummary } from './create-summary.mts';
export { EXIT_CANCELLED, EXIT_FAILED, EXIT_HOLDS, EXIT_UNSETTLED, EXIT_VIOLATED, exitCode } from './exit.mts';
export { renderJson } from './json.mts';
export { renderPullRequest } from './markdown.mts';
export {
  Action,
  Answer,
  Change,
  ClauseEdit,
  ClauseReport,
  Command,
  ContractReport,
  DecidedBy,
  DocumentProblem,
  Edit,
  Failure,
  FileOutcome,
  Finding,
  FindingReport,
  Fix,
  Funnel,
  Kind,
  Next,
  Patch,
  PatchedFile,
  Piece,
  PieceKind,
  Project,
  Question,
  QuestionEffect,
  QuestionReport,
  Reason,
  Report,
  Source,
  State,
  Summary,
  Verdict,
} from './model/index.mts';
export type { ReadLineInput, SourceLines, Terminal } from './model/index.mts';
export { createMapSources, NO_SOURCES } from './sources.mts';
export { formatCost, formatDuration, formatPercent, renderQuestion, renderTerminal, wrapText } from './terminal/index.mts';
