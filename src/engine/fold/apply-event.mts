/** Applying one streamed protocol `Event` onto disk and into a `FoldHandle`. */
import type { Event } from '../../protocol/index.mts';
import type { Answer } from '../../report/index.mts';
import { buildDecisionKey } from '../build-decision-key.mts';
import type { ProgressSink, ProgressUpdate } from '../types.mts';
import { applyContractEdit } from './apply-contract-edit.mts';
import { applyPatchEvent } from './apply-patch-event.mts';
import { recordQuestionEvent } from './record-question-event.mts';
import { recordReceiptEvent } from './record-receipt-event.mts';
import type { AnswerEvent, FoldHandle, ProgressEvent } from './types.mts';

/** Input of `applyFoldEvent`. */
type ApplyFoldEventInput = Readonly<{
  event: Event;
  fold: FoldHandle;
  sink: ProgressSink;
}>;

type ClauseEvent = Extract<Event, { event: 'clause' }>;
type AttachSuggestionInput = Readonly<{ base: Answer; event: AnswerEvent }>;
type AnswerEventInput = Readonly<{ event: AnswerEvent }>;
type AttachContractInput = Readonly<{ base: ProgressUpdate; event: ProgressEvent }>;
type ProgressEventInput = Readonly<{ event: ProgressEvent }>;
type RecordClauseInput = Readonly<{ event: ClauseEvent; fold: FoldHandle }>;
type RecordAnswerInput = Readonly<{ event: AnswerEvent; fold: FoldHandle }>;
type ForwardProgressInput = Readonly<{ event: ProgressEvent; sink: ProgressSink }>;
type EventHandler = (input: ApplyFoldEventInput) => Promise<void> | void;

function attachSuggestion({ base, event }: AttachSuggestionInput): Answer {
  if (event.suggestion === undefined) {
    return base;
  }

  return { ...base, suggestion: event.suggestion };
}

function buildAnswerValue({ event }: AnswerEventInput): Answer {
  const base: Answer = {
    clauses: event.clauses,
    contract: event.contract,
    evidence: event.evidence,
    text: event.text,
  };

  const withSuggestion = attachSuggestion({ base, event });

  if (event.verdict === undefined) {
    return withSuggestion;
  }

  return { ...withSuggestion, verdict: event.verdict };
}

function attachContract({ base, event }: AttachContractInput): ProgressUpdate {
  if (event.contract === undefined) {
    return base;
  }

  return { ...base, contract: event.contract };
}

function buildProgressUpdate({ event }: ProgressEventInput): ProgressUpdate {
  const base: ProgressUpdate = { text: event.text };
  const withContract = attachContract({ base, event });

  if (event.clause === undefined) {
    return withContract;
  }

  return { ...withContract, clause: event.clause };
}

function recordClauseDecision({ event, fold }: RecordClauseInput): void {
  fold.markContractTouched({ name: event.contract });

  const key = buildDecisionKey({ clause: event.clause, contract: event.contract });

  fold.addDecision({ decision: { event, isCacheable: true }, key });
}

function recordAnswerEvent({ event, fold }: RecordAnswerInput): void {
  const answer = buildAnswerValue({ event });

  fold.recordAnswer({ answer });
}

function forwardProgress({ event, sink }: ForwardProgressInput): void {
  const update = buildProgressUpdate({ event });

  sink(update);
}

function handleAnswerEvent({ event, fold }: ApplyFoldEventInput): void {
  if (event.event === 'answer') {
    recordAnswerEvent({ event, fold });
  }
}

function handleClauseEvent({ event, fold }: ApplyFoldEventInput): void {
  if (event.event === 'clause') {
    recordClauseDecision({ event, fold });
  }
}

async function handleContractEvent({ event, fold }: ApplyFoldEventInput): Promise<void> {
  if (event.event === 'contract') {
    await applyContractEdit({ edit: event, fold });
  }
}

function handleCostEvent({ event, fold }: ApplyFoldEventInput): void {
  if (event.event === 'cost') {
    fold.recordCost({ usd: event.usd });
  }
}

function handleDoneEvent({ event, fold }: ApplyFoldEventInput): void {
  if (event.event === 'done') {
    fold.recordDone({ done: event });
  }
}

function handleFunnelEvent({ event, fold }: ApplyFoldEventInput): void {
  if (event.event === 'funnel') {
    fold.recordFunnel({ event });
  }
}

async function handlePatchEvent({ event, fold }: ApplyFoldEventInput): Promise<void> {
  if (event.event === 'patch') {
    await applyPatchEvent({ fold, patch: event });
  }
}

function handlePieceEvent({ event, fold }: ApplyFoldEventInput): void {
  if (event.event === 'piece') {
    fold.recordPiece({ piece: event });
  }
}

function handleProgressEvent({ event, sink }: ApplyFoldEventInput): void {
  if (event.event === 'progress') {
    forwardProgress({ event, sink });
  }
}

async function handleQuestionEvent({ event, fold }: ApplyFoldEventInput): Promise<void> {
  if (event.event === 'question') {
    await recordQuestionEvent({ asked: event, fold });
  }
}

async function handleReceiptEvent({ event, fold }: ApplyFoldEventInput): Promise<void> {
  if (event.event === 'receipt') {
    await recordReceiptEvent({ fold, update: event });
  }
}

function handleTimingEvent({ event, fold }: ApplyFoldEventInput): void {
  if (event.event === 'timing') {
    fold.recordTiming({ stages: event.stages });
  }
}

function handleWroteEvent({ event, fold }: ApplyFoldEventInput): void {
  if (event.event === 'wrote') {
    fold.recordWrote({ path: event.path });
  }
}

const EVENT_HANDLERS = {
  answer: handleAnswerEvent,
  clause: handleClauseEvent,
  contract: handleContractEvent,
  cost: handleCostEvent,
  done: handleDoneEvent,
  funnel: handleFunnelEvent,
  patch: handlePatchEvent,
  piece: handlePieceEvent,
  progress: handleProgressEvent,
  question: handleQuestionEvent,
  receipt: handleReceiptEvent,
  timing: handleTimingEvent,
  wrote: handleWroteEvent,
} as const satisfies Readonly<Record<Event['event'], EventHandler>>;

/** Applies one streamed protocol event to disk and `fold`, forwarding progress events to `sink`. */
export async function applyFoldEvent(input: ApplyFoldEventInput): Promise<void> {
  await EVENT_HANDLERS[input.event.event](input);
}
