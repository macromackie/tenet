/** Closure handle and snapshot types for folding streamed job events onto disk and into a report. */
import type { Option } from 'effect';
import type { DoneEvent, Event, StageTiming } from '../../protocol/index.mts';
import type { Action, Answer, Change, ClauseEdit, Command, Failure, Funnel, Patch } from '../../report/index.mts';
import type { ProjectContext } from '../context/index.mts';
import type { Decision } from '../settle-contracts.mts';

/** Narrowed protocol events handled by specialized fold modules. */
export type ContractEvent = Extract<Event, { readonly event: 'contract' }>;
export type PatchEvent = Extract<Event, { readonly event: 'patch' }>;
export type PieceEvent = Extract<Event, { readonly event: 'piece' }>;
export type QuestionEvent = Extract<Event, { readonly event: 'question' }>;
export type ReceiptEvent = Extract<Event, { readonly event: 'receipt' }>;
export type FunnelEvent = Extract<Event, { readonly event: 'funnel' }>;
export type AnswerEvent = Extract<Event, { readonly event: 'answer' }>;
export type ProgressEvent = Extract<Event, { readonly event: 'progress' }>;

/** Input of `FoldHandle.record`. */
export type RecordChangeInput = Readonly<{
  action: Action;
  clause?: ClauseEdit;
  path: string;
  what: string;
}>;

/** Input of `FoldHandle.fail`. */
export type FailInput = Readonly<{ failure: Failure }>;

/** Input of `FoldHandle.setDirectory`. */
export type SetDirectoryInput = Readonly<{ directory: string; name: string }>;

/** Input of `FoldHandle.addDecision`. */
export type AddDecisionInput = Readonly<{ decision: Decision; key: string }>;

/** Input of `FoldHandle.markDecisionUncacheable`. */
export type MarkDecisionUncacheableInput = Readonly<{ key: string }>;

/** Input of `FoldHandle.findDirectory`. */
export type FindDirectoryInput = Readonly<{ name: string }>;

/** Input of `FoldHandle.markContractTouched`. */
export type MarkContractTouchedInput = Readonly<{ name: string }>;

/** Input of `FoldHandle.markRaisedQuestion`. */
export type MarkRaisedQuestionInput = Readonly<{ contract: string; id: string }>;

/** Input of `FoldHandle.mergePatch`. */
export type MergePatchInput = Readonly<{ patch: Patch }>;

/** Input of `FoldHandle.hasCreatedPath`. */
export type HasCreatedPathInput = Readonly<{ path: string }>;

/** Input of `FoldHandle.recordAnswer`. */
export type RecordAnswerInput = Readonly<{ answer: Answer }>;

/** Input of `FoldHandle.recordCost`. */
export type RecordCostInput = Readonly<{ usd: number }>;

/** Input of `FoldHandle.recordDone`. */
export type RecordDoneInput = Readonly<{ done: DoneEvent }>;

/** Input of `FoldHandle.recordFunnel`. */
export type RecordFunnelInput = Readonly<{ event: FunnelEvent }>;

/** Input of `FoldHandle.recordPiece`. */
export type RecordPieceInput = Readonly<{ piece: PieceEvent }>;

/** Input of `FoldHandle.recordWrote`. */
export type RecordWroteInput = Readonly<{ path: string }>;

/** Input of `FoldHandle.recordTiming`. */
export type RecordTimingInput = Readonly<{ stages: readonly StageTiming[] }>;

/** Immutable snapshot of everything folded from a job so far. */
export type FoldSnapshot = Readonly<{
  answer?: Answer;
  changes: readonly Change[];
  costs: readonly number[];
  decisions: ReadonlyMap<string, Decision>;
  done?: DoneEvent;
  failures: readonly Failure[];
  funnel?: Funnel;
  isBroken: boolean;
  isCancelled: boolean;
  patch?: Patch;
  pieces: readonly PieceEvent[];
  raisedQuestionKeys: ReadonlySet<string>;
  stages?: readonly StageTiming[];
  touchedContractNames: ReadonlySet<string>;
}>;

/** Stateful fold handle owning all mutable accumulation privately inside its closure. */
export type FoldHandle = Readonly<{
  addDecision: (input: AddDecisionInput) => void;
  command: Command;
  context: ProjectContext;
  fail: (input: FailInput) => void;
  findDirectory: (input: FindDirectoryInput) => Option.Option<string>;
  hasCreatedPath: (input: HasCreatedPathInput) => boolean;
  isBroken: () => boolean;
  isBudgetSpent: () => boolean;
  markCancelled: () => void;
  markContractTouched: (input: MarkContractTouchedInput) => void;
  markDecisionUncacheable: (input: MarkDecisionUncacheableInput) => void;
  markRaisedQuestion: (input: MarkRaisedQuestionInput) => void;
  mergePatch: (input: MergePatchInput) => void;
  readSnapshot: () => FoldSnapshot;
  record: (input: RecordChangeInput) => void;
  recordAnswer: (input: RecordAnswerInput) => void;
  recordCost: (input: RecordCostInput) => void;
  recordDone: (input: RecordDoneInput) => void;
  recordFunnel: (input: RecordFunnelInput) => void;
  recordPiece: (input: RecordPieceInput) => void;
  recordTiming: (input: RecordTimingInput) => void;
  recordWrote: (input: RecordWroteInput) => void;
  setDirectory: (input: SetDirectoryInput) => void;
  sumCostUsd: () => number;
}>;
