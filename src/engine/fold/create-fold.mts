/** Creating a `FoldHandle` over a private closure-backed `FoldStore`. */
import { Option } from 'effect';
import type { ProjectInventory } from '../../contracts/index.mts';
import type { Action, Command, Funnel } from '../../report/index.mts';
import type { ProjectContext } from '../context/index.mts';
import { buildFailure, buildJobFailure, buildProtocolFailure, REPORT_BUG } from '../failure/index.mts';
import { FoldStore } from './build-fold-records.mts';
import { buildQuestionKey } from './build-question-key.mts';
import type {
  AddDecisionInput,
  FailInput,
  FindDirectoryInput,
  FoldHandle,
  FoldSnapshot,
  FunnelEvent,
  HasCreatedPathInput,
  MarkContractTouchedInput,
  MarkDecisionUncacheableInput,
  MarkRaisedQuestionInput,
  MergePatchInput,
  RecordAnswerInput,
  RecordChangeInput,
  RecordCostInput,
  RecordDoneInput,
  RecordFunnelInput,
  RecordPieceInput,
  RecordTimingInput,
  RecordWroteInput,
  SetDirectoryInput,
} from './types.mts';

/** Input of `createFold`. */
type CreateFoldInput = Readonly<{
  command: Command;
  context: ProjectContext;
  loaded: ProjectInventory;
}>;

type BuildFunnelInput = Readonly<{ budgetUsd: number; event: FunnelEvent }>;
type HandleStoreInput = Readonly<{ command: Command; context: ProjectContext; store: FoldStore }>;
type StoreOnlyInput = Readonly<{ store: FoldStore }>;
type ContextStoreInput = Readonly<{ context: ProjectContext; store: FoldStore }>;

type RecordMethods = Pick<
  FoldHandle,
  'fail' | 'record' | 'recordAnswer' | 'recordCost' | 'recordDone' | 'recordFunnel' | 'recordPiece' | 'recordTiming' | 'recordWrote'
>;

type TrackingMethods = Pick<
  FoldHandle,
  | 'addDecision'
  | 'findDirectory'
  | 'hasCreatedPath'
  | 'markCancelled'
  | 'markContractTouched'
  | 'markDecisionUncacheable'
  | 'markRaisedQuestion'
  | 'mergePatch'
  | 'setDirectory'
>;

type QueryMethods = Pick<FoldHandle, 'isBroken' | 'isBudgetSpent' | 'readSnapshot' | 'sumCostUsd'>;

function buildFunnelValue({ budgetUsd, event }: BuildFunnelInput): Funnel {
  return {
    budget_usd: budgetUsd,
    bugs_confirmed: event.bugs_confirmed,
    candidates: event.candidates,
    clauses_passed: event.clauses_passed,
    fixes_kept: event.fixes_kept,
    pieces_visited: event.pieces_visited,
  };
}

type RecordDoneEventInput = RecordDoneInput & StoreOnlyInput;
type RecordFunnelEventInput = RecordFunnelInput & HandleStoreInput;
type PickWroteActionInput = Readonly<{ isKnown: boolean }>;
type FindTrackedDirectoryInput = FindDirectoryInput & StoreOnlyInput;

function recordDoneEvent({ done, store }: RecordDoneEventInput): void {
  if (done.error !== undefined) {
    if (done.error.code === 'cancelled') {
      store.markCancelled();
    } else {
      const failure = buildJobFailure({ error: done.error });

      store.addFailure({ failure });
    }
  }

  store.setDone({ done });
}

function recordFunnelEvent({ command, context, event, store }: RecordFunnelEventInput): void {
  if (command !== 'improve' || store.hasFunnel()) {
    store.markBroken();

    const failure = buildFailure({
      code: 'worker_broken',
      help: REPORT_BUG,
      message:
        'The Tenet worker broke the job protocol: it sent a `funnel` event that only one `improve` job may send, once.',
    });

    store.addFailure({ failure });

    return;
  }

  const funnel = buildFunnelValue({ budgetUsd: context.settings.budget_usd, event });

  store.setFunnel({ funnel });
}

function pickWroteAction({ isKnown }: PickWroteActionInput): Action {
  if (isKnown) {
    return 'updated';
  }

  return 'created';
}

function buildRecordMethods({ command, context, store }: HandleStoreInput): RecordMethods {
  function fail({ failure }: FailInput): void {
    store.addFailure({ failure });
  }

  function record(input: RecordChangeInput): void {
    store.upsertChange(input);
  }

  function recordAnswer({ answer }: RecordAnswerInput): void {
    store.setAnswer({ answer });
  }

  function recordCost({ usd }: RecordCostInput): void {
    store.addCost({ usd });
  }

  function recordDone({ done }: RecordDoneInput): void {
    recordDoneEvent({ done, store });
  }

  function recordFunnel({ event }: RecordFunnelInput): void {
    recordFunnelEvent({ command, context, event, store });
  }

  function recordPiece({ piece }: RecordPieceInput): void {
    store.addPiece({ piece });
  }

  function recordTiming({ stages }: RecordTimingInput): void {
    store.setStages({ stages });
  }

  function recordWrote({ path }: RecordWroteInput): void {
    const isKnown = store.hasKnownFile({ path });
    const action = pickWroteAction({ isKnown });

    store.upsertChange({ action, path, what: 'generated' });
  }

  return { fail, record, recordAnswer, recordCost, recordDone, recordFunnel, recordPiece, recordTiming, recordWrote };
}

function findTrackedDirectory({ name, store }: FindTrackedDirectoryInput): Option.Option<string> {
  const found = store.readDirectory({ name });

  if (Option.isSome(found)) {
    return found;
  }

  const quoted = JSON.stringify(name);
  const message = `The worker named the contract ${quoted}, which does not exist.`;
  const failure = buildProtocolFailure({ message });

  store.addFailure({ failure });

  return Option.none();
}

function buildTrackingMethods({ store }: StoreOnlyInput): TrackingMethods {
  function findDirectory({ name }: FindDirectoryInput): Option.Option<string> {
    return findTrackedDirectory({ name, store });
  }

  function setDirectory({ directory, name }: SetDirectoryInput): void {
    store.setDirectory({ directory, name });
  }

  function hasCreatedPath({ path }: HasCreatedPathInput): boolean {
    return store.hasCreatedPath({ path });
  }

  function addDecision({ decision, key }: AddDecisionInput): void {
    store.setDecision({ decision, key });
  }

  function markDecisionUncacheable({ key }: MarkDecisionUncacheableInput): void {
    store.markDecisionUncacheable({ key });
  }

  function markContractTouched({ name }: MarkContractTouchedInput): void {
    store.addTouchedContract({ name });
  }

  function markRaisedQuestion({ contract, id }: MarkRaisedQuestionInput): void {
    const key = buildQuestionKey({ contract, id });

    store.addRaisedQuestionKey({ key });
  }

  function mergePatch({ patch }: MergePatchInput): void {
    store.mergePatch({ patch });
  }

  function markCancelled(): void {
    store.markCancelled();
  }

  return {
    addDecision,
    findDirectory,
    hasCreatedPath,
    markCancelled,
    markContractTouched,
    markDecisionUncacheable,
    markRaisedQuestion,
    mergePatch,
    setDirectory,
  };
}

function buildQueryMethods({ context, store }: ContextStoreInput): QueryMethods {
  function sumCostUsd(): number {
    const done = store.readDone();

    if (Option.isSome(done)) {
      return done.value.cost_usd;
    }

    return store.sumCosts();
  }

  function isBudgetSpent(): boolean {
    return sumCostUsd() >= context.settings.budget_usd;
  }

  function isBroken(): boolean {
    return store.isBroken();
  }

  function readSnapshot(): FoldSnapshot {
    return store.readSnapshot();
  }

  return { isBroken, isBudgetSpent, readSnapshot, sumCostUsd };
}

/** Creates an empty `FoldHandle` initialized with the project's known contract directories and files. */
export function createFold({ command, context, loaded }: CreateFoldInput): FoldHandle {
  const store = new FoldStore({ loaded });
  const records = buildRecordMethods({ command, context, store });
  const tracking = buildTrackingMethods({ store });
  const queries = buildQueryMethods({ context, store });

  return { command, context, ...records, ...tracking, ...queries };
}
