/** Schemas of the building blocks: shared fields, clauses, findings, cases and receipts. */
import { Schema } from 'effect';

/**
 * Marks a field a writer may leave out. The shared shapes keep such a field as `?:`, as the job protocol writes it,
 * so this is the one place that builds one.
 */
// ast-grep-ignore: absent-schema-fields-typescript -- The shared wire shapes keep optional fields as `?:`, not as an Option.
export const allowOmitted = Schema.optionalKey;

/**
 * Marks a field the job protocol writes as null when it has no value. The shared shapes keep the null, so this is the
 * one place that builds such a field.
 */
// ast-grep-ignore: absent-schema-fields-typescript, schema-names-typescript -- The shared wire shapes keep null fields as null, and this names a builder, not a schema.
export const allowNull = Schema.NullOr;

/** A list of strings, such as paths or argv. */
export const Texts = Schema.Array(Schema.String);

/** A string field a writer may leave out. */
export const OptionalText = allowOmitted(Schema.String);

/** An integer field a writer may leave out. */
export const OptionalInt = allowOmitted(Schema.Int);

/** A string field the job protocol writes as null when it has no value. */
export const NullableText = allowNull(Schema.String);

/** An integer field the job protocol writes as null when it has no value. */
export const NullableInt = allowNull(Schema.Int);

/** The state a case expects. */
const Expected = Schema.Literals(['holds', 'violated']);

/** The role of an agent. */
export const Role = Schema.Literals(['examiner', 'keeper', 'lead']);

/** The state of one clause. */
export const State = Schema.Literals(['holds', 'violated', 'unverified']);

/** The state of one clause. */
export type State = typeof State.Type;

/** Why a clause is unverified. */
export const Reason = Schema.Literals([
  'behavior_changed',
  'budget',
  'check_error',
  'disagreement',
  'exam_failed',
  'keeper_error',
  'no_model',
  'not_examined',
  'receipt_stale',
]);

/** Why a clause is unverified. */
export type Reason = typeof Reason.Type;

/** The kind of a piece. */
export const Kind = Schema.Literals(['boundary', 'function', 'machine', 'package']);

/** The kind of a piece. */
export type Kind = typeof Kind.Type;

const DerivedSource = Schema.Struct({ from: Schema.String, type: Schema.Literal('derived') });
const ObservedSource = Schema.Struct({ type: Schema.Literal('observed') });
const PackSource = Schema.Struct({ type: Schema.Literal('pack') });
const StatedSource = Schema.Struct({ by: OptionalText, on: OptionalText, type: Schema.Literal('stated') });

/** Who wrote a clause. */
export const Source = Schema.Union([DerivedSource, ObservedSource, PackSource, StatedSource]);

/** Who wrote a clause. */
export type Source = typeof Source.Type;

/** One clause of a parsed contract. `line` is the 1-based line of its heading. */
export const Clause = Schema.Struct({
  id: Schema.String,
  line: Schema.Int,
  prose: Schema.String,
  sentence: Schema.String,
  source: Source,
});

/** One clause of a parsed contract. `line` is the 1-based line of its heading. */
export type Clause = typeof Clause.Type;

/** A clause as the lead drafts it, before the CLI writes it. */
export const DraftClause = Schema.Struct({ prose: OptionalText, sentence: Schema.String, source: Source });

/** A clause as the lead drafts it, before the CLI writes it. */
export type DraftClause = typeof DraftClause.Type;

/** One exact replacement in one file. `path` is relative to the contract's scope. */
export const Edit = Schema.Struct({
  find: Schema.String,
  line: OptionalInt,
  occurrence: OptionalInt,
  path: Schema.String,
  replace: Schema.String,
});

/** One exact replacement in one file. `path` is relative to the contract's scope. */
export type Edit = typeof Edit.Type;

const Edits = Schema.Array(Edit);
const OptionalEdits = allowOmitted(Edits);

/** One exam case. It has `edits` or `tree`, never both. */
export const Case = Schema.Struct({
  edits: OptionalEdits,
  expected: Expected,
  kind: Schema.Literals(['bug', 'fix', 'good', 'rewrite']),
  name: Schema.String,
  tree: OptionalText,
  why: Schema.String,
});

/** One exam case. It has `edits` or `tree`, never both. */
export type Case = typeof Case.Type;

/** `assets/cases/<clause id>.json`. */
export const CasesFile = Schema.Struct({
  cases: Schema.Array(Case),
  clause: Schema.String,
  schema: Schema.Literal('tenet.cases/1'),
});

/** `assets/cases/<clause id>.json`. */
export type CasesFile = typeof CasesFile.Type;

/** A repair a keeper proposes. It is reported only after the failing check passes with it. */
export const Fix = Schema.Struct({ edits: Edits, summary: Schema.String });

/** A repair a keeper proposes. It is reported only after the failing check passes with it. */
export type Fix = typeof Fix.Type;

const OptionalFix = allowOmitted(Fix);

/** One located problem. `path` is relative to the project root, and lines are 1-based. */
export const Finding = Schema.Struct({
  column: OptionalInt,
  end_column: OptionalInt,
  end_line: OptionalInt,
  expected: OptionalText,
  fix: OptionalFix,
  label: Schema.String,
  line: Schema.Int,
  observed: OptionalText,
  path: Schema.String,
});

/** One located problem. `path` is relative to the project root, and lines are 1-based. */
export type Finding = typeof Finding.Type;

/** One listed check of a clause. `files` maps a path under `assets/` to its hash. */
export const CheckEntry = Schema.Struct({ files: Schema.Record(Schema.String, Schema.String), run: Texts });

/** One listed check of a clause. `files` maps a path under `assets/` to its hash. */
export type CheckEntry = typeof CheckEntry.Type;

/** The answers a keeper gave on one case. */
export const ExamResult = Schema.Struct({
  by: Schema.Literals(['reading', 'script']),
  case: Schema.String,
  expected: Expected,
  got: Schema.Array(State),
});

/** The answers a keeper gave on one case. */
export type ExamResult = typeof ExamResult.Type;

/** The last exam of one clause. `cases` is the hash of the cases file. */
export const Exam = Schema.Struct({
  cases: Schema.String,
  examiner: Schema.String,
  keeper: Schema.String,
  passed: Schema.Boolean,
  results: Schema.Array(ExamResult),
});

/** The last exam of one clause. `cases` is the hash of the cases file. */
export type Exam = typeof Exam.Type;

/** The receipt entry of one clause. */
export const ReceiptEntry = Schema.Struct({
  checks: Schema.Array(CheckEntry),
  exam: allowOmitted(Exam),
  sentence: Schema.String,
  settled_by: Schema.Literals(['none', 'reading', 'script']),
});

/** The receipt entry of one clause. */
export type ReceiptEntry = typeof ReceiptEntry.Type;

const Pack = Schema.Struct({ document: Schema.String, name: Schema.String, version: Schema.String });

/** `assets/receipt.json`. */
export const Receipt = Schema.Struct({
  clauses: Schema.Record(Schema.String, ReceiptEntry),
  contract: Schema.String,
  pack: allowOmitted(Pack),
  schema: Schema.Literal('tenet.receipt/1'),
});

/** `assets/receipt.json`. */
export type Receipt = typeof Receipt.Type;
