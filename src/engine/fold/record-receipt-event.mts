/** Recording a `receipt` event onto disk and invalidating any earlier cacheable verdict for that clause. */
import { Option, Result } from 'effect';
import { type Receipt, type ReceiptEntry, readReceipt, writeReceipt } from '../../contracts/index.mts';
import type { Action } from '../../report/index.mts';
import { buildDecisionKey } from '../build-decision-key.mts';
import { buildDocumentFailure } from '../failure/index.mts';
import type { FoldHandle, ReceiptEvent } from './types.mts';

/** Input of `recordReceiptEvent`. */
type RecordReceiptEventInput = Readonly<{ fold: FoldHandle; update: ReceiptEvent }>;

type DescribeReceiptInput = Readonly<{ before?: ReceiptEntry; entry: ReceiptEntry }>;
type MergeReceiptInput = Readonly<{ current: Receipt; update: ReceiptEvent }>;
type ExistingReceiptInput = Readonly<{ existing: Option.Option<Receipt> }>;

type ApplyReceiptWriteInput = Readonly<{
  directory: string;
  existing: Option.Option<Receipt>;
  fold: FoldHandle;
  update: ReceiptEvent;
}>;

function describeReceiptChange({ before, entry }: DescribeReceiptInput): string {
  if (entry.exam !== undefined) {
    if (entry.exam.passed) {
      return 'the keeper passed its exam';
    }

    return 'the keeper failed its exam';
  }

  if (before?.exam !== undefined) {
    return "dropped the clause's exam";
  }

  return "recorded the clause's checks";
}

function mergeReceiptEntry({ current, update }: MergeReceiptInput): Receipt {
  const existingEntries = Object.entries(current.clauses);

  // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps its clauses as a plain object.
  const nextClauses: Record<string, ReceiptEntry> = Object.fromEntries([
    ...existingEntries,
    [update.clause, update.entry],
  ]);

  return { ...current, clauses: nextClauses };
}

function pickReceiptAction({ existing }: ExistingReceiptInput): Action {
  if (Option.isSome(existing)) {
    return 'updated';
  }

  return 'created';
}

function describeEntry({ current, update }: MergeReceiptInput): string {
  const before = current.clauses[update.clause];

  if (before === undefined) {
    return describeReceiptChange({ entry: update.entry });
  }

  return describeReceiptChange({ before, entry: update.entry });
}

type ResolveReceiptInput = Readonly<{ existing: Option.Option<Receipt>; update: ReceiptEvent }>;

type SaveReceiptInput = Readonly<{
  action: Action;
  directory: string;
  fold: FoldHandle;
  nextReceipt: Receipt;
  update: ReceiptEvent;
  what: string;
}>;

function resolveCurrentReceipt({ existing, update }: ResolveReceiptInput): Receipt {
  return Option.getOrElse(existing, () => ({
    clauses: {},
    contract: update.contract,
    schema: 'tenet.receipt/1' as const,
  }));
}

async function saveReceiptAndRecord({ action, directory, fold, nextReceipt, update, what }: SaveReceiptInput): Promise<void> {
  const { root } = fold.context.project;
  const written = await writeReceipt({ directory, receipt: nextReceipt, root });

  if (Result.isFailure(written)) {
    const failure = buildDocumentFailure({ problem: written.failure });

    fold.fail({ failure });

    return;
  }

  fold.record({ action, path: `${directory}/assets/receipt.json`, what });
  fold.markContractTouched({ name: update.contract });
}

async function writeUpdatedReceipt({ directory, existing, fold, update }: ApplyReceiptWriteInput): Promise<void> {
  const action = pickReceiptAction({ existing });
  const current = resolveCurrentReceipt({ existing, update });
  const what = describeEntry({ current, update });
  const decisionKey = buildDecisionKey({ clause: update.clause, contract: update.contract });

  fold.markDecisionUncacheable({ key: decisionKey });

  const nextReceipt = mergeReceiptEntry({ current, update });

  await saveReceiptAndRecord({ action, directory, fold, nextReceipt, update, what });
}

/** Stores a clause's new receipt entry and marks any earlier decision for that clause uncacheable. */
export async function recordReceiptEvent({ fold, update }: RecordReceiptEventInput): Promise<void> {
  const directory = fold.findDirectory({ name: update.contract });

  if (Option.isNone(directory)) {
    return;
  }

  const { root } = fold.context.project;
  const existingResult = await readReceipt({ directory: directory.value, root });

  if (Result.isFailure(existingResult)) {
    const failure = buildDocumentFailure({ problem: existingResult.failure });

    fold.fail({ failure });

    return;
  }

  await writeUpdatedReceipt({ directory: directory.value, existing: existingResult.success, fold, update });
}
