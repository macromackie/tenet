/** Effect schemas and derived types of the unified `tenet.report/1` value. */
import { Schema } from 'effect';
import { Finding, Kind, Question, Reason, Source, StageTiming, State } from '../../protocol/index.mts';

/**
 * Marks an optional field on the `tenet.report/1` JSON shape that is omitted when absent, matching
 * `schemas/report.schema.json`.
 */
// ast-grep-ignore: absent-schema-fields-typescript -- The committed `tenet.report/1` JSON shape omits absent optional fields as `?:`.
const allowOmitted = Schema.optionalKey;

const Texts = Schema.Array(Schema.String);
const OptionalText = allowOmitted(Schema.String);
const OptionalInt = allowOmitted(Schema.Int);
const OptionalNumber = allowOmitted(Schema.Finite);

/** The command that built a report. */
export const Command = Schema.Literals(['ask', 'check', 'fix', 'home', 'improve', 'require', 'review', 'scan']);

/** The command that built a report. */
export type Command = typeof Command.Type;

/** The fixed `schema` value of a report, `tenet.report/1`. */
const ReportVersion = Schema.Literal('tenet.report/1');

/** What Tenet did to a file it wrote. */
export const Action = Schema.Literals(['created', 'removed', 'updated']);

/** What Tenet did to a file it wrote. */
export type Action = typeof Action.Type;

/** What `tenet fix` did with one file of its patch. */
export const FileOutcome = Schema.Literals(['applied', 'created', 'left_alone']);

/** What `tenet fix` did with one file of its patch. */
export type FileOutcome = typeof FileOutcome.Type;

/** What decided a clause in one job: a script, a reading, a second reader, or nothing. */
export const DecidedBy = Schema.Literals(['none', 'reading', 'script', 'second_reader']);

/** What decided a clause in one job: a script, a reading, a second reader, or nothing. */
export type DecidedBy = typeof DecidedBy.Type;

/** The kind of a piece found by a scan: a `Kind`, a mix to split, or exempt. */
export const PieceKind = Schema.Literals(['boundary', 'exempt', 'function', 'machine', 'mixed', 'package']);

/** The kind of a piece found by a scan: a `Kind`, a mix to split, or exempt. */
export type PieceKind = typeof PieceKind.Type;

/** One line of source an answer rests on. */
const Evidence = Schema.Struct({ line: Schema.Int, path: Schema.String, text: Schema.String });

/** A clause sentence before and after a change. */
export const ClauseEdit = Schema.Struct({ after: Schema.String, before: Schema.String });

/** A clause sentence before and after a change. */
export type ClauseEdit = typeof ClauseEdit.Type;

/** A keeper's short verdict on a question. */
export const Verdict = Schema.Literals(['depends', 'no', 'yes']);

/** A keeper's short verdict on a question. */
export type Verdict = typeof Verdict.Type;

/** A keeper's answer from `tenet ask`. `clauses` are the ids it rests on. */
export const Answer = Schema.Struct({
  clauses: Texts,
  contract: Schema.String,
  evidence: Schema.Array(Evidence),
  suggestion: OptionalText,
  text: Schema.String,
  verdict: allowOmitted(Verdict),
});

/** A keeper's answer from `tenet ask`. `clauses` are the ids it rests on. */
export type Answer = typeof Answer.Type;

/** A file Tenet wrote. `what` says why, and `clause` is set when the change rewrote a clause sentence. */
export const Change = Schema.Struct({
  action: Action,
  clause: allowOmitted(ClauseEdit),
  path: Schema.String,
  what: Schema.String,
});

/** A file Tenet wrote. `what` says why, and `clause` is set when the change rewrote a clause sentence. */
export type Change = typeof Change.Type;

/** A clause a patch repairs. */
const FixedClause = Schema.Struct({ clause: Schema.String, contract: Schema.String });

/** One file of a patch and what happened to it. */
export const PatchedFile = Schema.Struct({ outcome: FileOutcome, path: Schema.String });

/** One file of a patch and what happened to it. */
export type PatchedFile = typeof PatchedFile.Type;

/** The patch of `tenet fix`, with the keepers and suites that accepted it. */
export const Patch = Schema.Struct({
  accepted_by: Texts,
  diff: Schema.String,
  files: Schema.Array(PatchedFile),
  fixes: Schema.Array(FixedClause),
});

/** The patch of `tenet fix`, with the keepers and suites that accepted it. */
export type Patch = typeof Patch.Type;

/** What one `tenet improve` run got through. */
export const Funnel = Schema.Struct({
  budget_usd: OptionalNumber,
  bugs_confirmed: Schema.Int,
  candidates: Schema.Int,
  clauses_passed: Schema.Int,
  fixes_kept: Schema.Int,
  pieces_visited: Schema.Int,
});

/** What one `tenet improve` run got through. */
export type Funnel = typeof Funnel.Type;

/** One part of a proposed split. */
const Split = Schema.Struct({ kind: Kind, path: Schema.String });

/** One row of the map: a scope folder or file, its kind, its clause counts and a proposed split. */
export const Piece = Schema.Struct({
  holds: Schema.Int,
  kind: PieceKind,
  path: Schema.String,
  reason: OptionalText,
  split: Schema.Array(Split),
  unverified: Schema.Int,
  violated: Schema.Int,
});

/** One row of the map: a scope folder or file, its kind, its clause counts and a proposed split. */
export type Piece = typeof Piece.Type;

/** A malformed file that Tenet could not read, located at a 1-based line and optional column. */
export const DocumentProblem = Schema.Struct({
  column: OptionalInt,
  label: OptionalText,
  line: Schema.Int,
  path: Schema.String,
});

/** A malformed file that Tenet could not read, located at a 1-based line and optional column. */
export type DocumentProblem = typeof DocumentProblem.Type;

/** Tenet itself failed: a stable snake case code, what failed, an optional document problem, and help. */
export const Failure = Schema.Struct({
  code: Schema.String,
  document: allowOmitted(DocumentProblem),
  help: OptionalText,
  message: Schema.String,
});

/** Tenet itself failed: a stable snake case code, what failed, an optional document problem, and help. */
export type Failure = typeof Failure.Type;

/** A command to run next, and why. */
export const Next = Schema.Struct({ command: Schema.String, why: Schema.String });

/** A command to run next, and why. */
export type Next = typeof Next.Type;

/** The project a report is about: its name, absolute root, contract count, and configured packs. */
export const Project = Schema.Struct({
  contracts: Schema.Int,
  name: Schema.String,
  packs: Texts,
  root: Schema.String,
});

/** The project a report is about: its name, absolute root, contract count, and configured packs. */
export type Project = typeof Project.Type;

/** The counts of a run. `catch_rate` and `script_share` are shares from 0 to 1, absent until known. */
export const Summary = Schema.Struct({
  by_reading: Schema.Int,
  by_script: Schema.Int,
  cached: Schema.Int,
  catch_rate: OptionalNumber,
  cost_usd: Schema.Finite,
  duration_ms: Schema.Int,
  holds: Schema.Int,
  questions: Schema.Int,
  script_share: OptionalNumber,
  stages: allowOmitted(Schema.Array(StageTiming)),
  unverified: Schema.Int,
  violated: Schema.Int,
});

/** The counts of a run. `catch_rate` and `script_share` are shares from 0 to 1, absent until known. */
export type Summary = typeof Summary.Type;

/** A located finding, with how it was found and optional raw check output tail. */
export const FindingReport = Schema.Struct({
  ...Finding.fields,
  found_by: Schema.String,
  output: OptionalText,
});

/** A located finding, with how it was found and optional raw check output tail. */
export type FindingReport = typeof FindingReport.Type;

/** One clause as a command saw it: its state, what decided it, and what was found. */
export const ClauseReport = Schema.Struct({
  by: DecidedBy,
  cached: Schema.Boolean,
  findings: Schema.Array(FindingReport),
  id: Schema.String,
  reason: allowOmitted(Reason),
  sentence: Schema.String,
  source: Source,
  state: State,
});

/** One clause as a command saw it: its state, what decided it, and what was found. */
export type ClauseReport = typeof ClauseReport.Type;

/** One contract and the clauses a command considered. `dir` is relative to the project root. */
export const ContractReport = Schema.Struct({
  clauses: Schema.Array(ClauseReport),
  dir: Schema.String,
  kind: allowOmitted(Kind),
  name: Schema.String,
  pack: OptionalText,
});

/** One contract and the clauses a command considered. `dir` is relative to the project root. */
export type ContractReport = typeof ContractReport.Type;

/** An open question and the contract whose keeper, or the lead, asked it. */
export const QuestionReport = Schema.Struct({
  ...Question.fields,
  contract: Schema.String,
});

/** An open question and the contract whose keeper, or the lead, asked it. */
export type QuestionReport = typeof QuestionReport.Type;

/** The one value every command builds. All three renderings are produced from it alone. */
export const Report = Schema.Struct({
  answer: allowOmitted(Answer),
  changes: Schema.Array(Change),
  command: Command,
  contracts: Schema.Array(ContractReport),
  failure: allowOmitted(Failure),
  funnel: allowOmitted(Funnel),
  next: Schema.Array(Next),
  notices: Texts,
  patch: allowOmitted(Patch),
  pieces: Schema.Array(Piece),
  project: Project,
  questions: Schema.Array(QuestionReport),
  schema: ReportVersion,
  summary: Summary,
});

/** The one value every command builds. All three renderings are produced from it alone. */
export type Report = typeof Report.Type;
