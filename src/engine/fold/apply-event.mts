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
type NonDiskEvent = Exclude<Event, { event: 'contract' | 'patch' | 'question' | 'receipt' }>;
type StreamEvent = Exclude<NonDiskEvent, { event: 'answer' | 'clause' | 'funnel' | 'piece' }>;

type AttachSuggestionInput = Readonly<{ base: Answer; event: AnswerEvent }>;
type AnswerEventInput = Readonly<{ event: AnswerEvent }>;
type AttachContractInput = Readonly<{ base: ProgressUpdate; event: ProgressEvent }>;
type ProgressEventInput = Readonly<{ event: ProgressEvent }>;
type RecordClauseInput = Readonly<{ event: ClauseEvent; fold: FoldHandle }>;
type RecordAnswerInput = Readonly<{ event: AnswerEvent; fold: FoldHandle }>;
type ForwardProgressInput = Readonly<{ event: ProgressEvent; sink: ProgressSink }>;
type ApplyNonDiskInput = Readonly<{ event: NonDiskEvent; fold: FoldHandle; sink: ProgressSink }>;
type ApplyStreamInput = Readonly<{ event: StreamEvent; fold: FoldHandle; sink: ProgressSink }>;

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

function applyStreamEvent({ event, fold, sink }: ApplyStreamInput): void {
  switch (event.event) {
    case 'cost': {
      fold.recordCost({ usd: event.usd });

      return;
    }
    case 'done': {
      fold.recordDone({ done: event });

      return;
    }
    case 'progress': {
      forwardProgress({ event, sink });

      return;
    }
    case 'timing': {
      fold.recordTiming({ stages: event.stages });

      return;
    }
    case 'wrote': {
      fold.recordWrote({ path: event.path });
    }
  }
}

type TailDiskEvent = Exclude<Event, { event: 'contract' | 'patch' }>;
type TailMemoryEvent = Exclude<NonDiskEvent, { event: 'answer' | 'clause' }>;
type ApplyTailDiskInput = Readonly<{ event: TailDiskEvent; fold: FoldHandle; sink: ProgressSink }>;
type ApplyTailMemoryInput = Readonly<{ event: TailMemoryEvent; fold: FoldHandle; sink: ProgressSink }>;

function applyTailMemoryEvent({ event, fold, sink }: ApplyTailMemoryInput): void {
  if (event.event === 'funnel') {
    fold.recordFunnel({ event });

    return;
  }

  if (event.event === 'piece') {
    fold.recordPiece({ piece: event });

    return;
  }

  applyStreamEvent({ event, fold, sink });
}

function applyNonDiskEvent({ event, fold, sink }: ApplyNonDiskInput): void {
  if (event.event === 'answer') {
    recordAnswerEvent({ event, fold });

    return;
  }

  if (event.event === 'clause') {
    recordClauseDecision({ event, fold });

    return;
  }

  applyTailMemoryEvent({ event, fold, sink });
}

async function applyTailDiskEvent({ event, fold, sink }: ApplyTailDiskInput): Promise<void> {
  if (event.event === 'question') {
    await recordQuestionEvent({ asked: event, fold });

    return;
  }

  if (event.event === 'receipt') {
    await recordReceiptEvent({ fold, update: event });

    return;
  }

  applyNonDiskEvent({ event, fold, sink });
}

/** Applies one streamed protocol event to disk and `fold`, forwarding progress events to `sink`. */
export async function applyFoldEvent({ event, fold, sink }: ApplyFoldEventInput): Promise<void> {
  if (event.event === 'contract') {
    await applyContractEdit({ edit: event, fold });

    return;
  }

  if (event.event === 'patch') {
    await applyPatchEvent({ fold, patch: event });

    return;
  }

  await applyTailDiskEvent({ event, fold, sink });
}
