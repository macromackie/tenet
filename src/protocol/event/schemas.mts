/** Schemas of the event lines the worker writes. */
import { Schema } from 'effect';
import { allowOmitted, Finding, Kind, NullableInt, NullableText, OptionalText, Reason, ReceiptEntry, Role, State, Texts } from '../clause/index.mts';
import { ContractChange, Question } from '../contract/index.mts';

/** The check that failed, as reported with a clause. */
export const FailedCheck = Schema.Struct({ exit: NullableInt, ms: Schema.Finite, output: Schema.String, run: Texts });

/** The check that failed, as reported with a clause. */
export type FailedCheck = typeof FailedCheck.Type;

const ErrorCode = Schema.Literals([
  'bad_request',
  'budget',
  'cancelled',
  'internal',
  'no_model',
  'protocol',
  'provider',
  'sandbox_unavailable',
]);

/** Why a job failed. */
export const JobError = Schema.Struct({ code: ErrorCode, message: Schema.String });

/** Why a job failed. */
export type JobError = typeof JobError.Type;

const EvidenceLine = Schema.Struct({ line: Schema.Int, path: Schema.String, text: Schema.String });
const Verdict = Schema.Literals(['depends', 'no', 'yes']);

const AnswerEvent = Schema.Struct({
  clauses: Texts,
  contract: Schema.String,
  event: Schema.Literal('answer'),
  evidence: Schema.Array(EvidenceLine),
  suggestion: OptionalText,
  text: Schema.String,
  verdict: allowOmitted(Verdict),
});

const ClauseEvent = Schema.Struct({
  by: Schema.Literals(['none', 'reading', 'script', 'second_reader']),
  check: allowOmitted(FailedCheck),
  clause: Schema.String,
  contract: Schema.String,
  cost_usd: Schema.Finite,
  event: Schema.Literal('clause'),
  findings: Schema.Array(Finding),
  reason: allowOmitted(Reason),
  state: State,
});

const ContractEvent = Schema.Struct({ change: ContractChange, event: Schema.Literal('contract'), name: Schema.String });
const CostEvent = Schema.Struct({ event: Schema.Literal('cost'), model: Schema.String, role: Role, usd: Schema.Finite });

const FunnelEvent = Schema.Struct({
  bugs_confirmed: Schema.Int,
  candidates: Schema.Int,
  clauses_passed: Schema.Int,
  event: Schema.Literal('funnel'),
  fixes_kept: Schema.Int,
  pieces_visited: Schema.Int,
});

const PatchedFile = Schema.Struct({ content: Schema.String, original: NullableText, path: Schema.String });
const FixedClause = Schema.Struct({ clause: Schema.String, contract: Schema.String });

const PatchEvent = Schema.Struct({
  accepted_by: Texts,
  diff: Schema.String,
  event: Schema.Literal('patch'),
  files: Schema.Array(PatchedFile),
  fixes: Schema.Array(FixedClause),
});

const PieceKind = Schema.Union([Kind, Schema.Literals(['exempt', 'mixed'])]);
const SplitPiece = Schema.Struct({ kind: Kind, path: Schema.String });
const SplitPieces = Schema.Array(SplitPiece);

const PieceEvent = Schema.Struct({
  event: Schema.Literal('piece'),
  kind: PieceKind,
  path: Schema.String,
  reason: OptionalText,
  split: allowOmitted(SplitPieces),
});

const ProgressEvent = Schema.Struct({
  clause: OptionalText,
  contract: OptionalText,
  event: Schema.Literal('progress'),
  text: Schema.String,
});

const QuestionEvent = Schema.Struct({ contract: Schema.String, event: Schema.Literal('question'), question: Question });

const ReceiptEvent = Schema.Struct({
  clause: Schema.String,
  contract: Schema.String,
  entry: ReceiptEntry,
  event: Schema.Literal('receipt'),
});

const WroteEvent = Schema.Struct({ event: Schema.Literal('wrote'), path: Schema.String });

/** Aggregated span count, cumulative duration, and error count for one traced stage. */
export const StageTiming = Schema.Struct({
  calls: Schema.Int,
  duration_ms: Schema.Int,
  errors: Schema.Int,
  stage: Schema.String,
});

/** Aggregated span count, cumulative duration, and error count for one traced stage. */
export type StageTiming = typeof StageTiming.Type;

/** Stage timing rollup emitted when a job finishes or stops. */
const TimingEvent = Schema.Struct({
  event: Schema.Literal('timing'),
  stages: Schema.Array(StageTiming),
});

/** The last event of every job. */
export const DoneEvent = Schema.Struct({
  cost_usd: Schema.Finite,
  error: allowOmitted(JobError),
  event: Schema.Literal('done'),
  ok: Schema.Boolean,
  requests: Schema.Int,
});

/** The last event of every job. */
export type DoneEvent = typeof DoneEvent.Type;

/** One event line the worker writes. */
export const Event = Schema.Union([
  AnswerEvent,
  ClauseEvent,
  ContractEvent,
  CostEvent,
  DoneEvent,
  FunnelEvent,
  PatchEvent,
  PieceEvent,
  ProgressEvent,
  QuestionEvent,
  ReceiptEvent,
  TimingEvent,
  WroteEvent,
]);

/** One event line the worker writes. */
export type Event = typeof Event.Type;

/** Sends one event to the CLI. */
export type Emit = (event: Event) => void;
