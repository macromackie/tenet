/** One `examine` job on some clauses of one synced pack contract, run in-process through the job handler. */
import { handlers } from '../jobs/index.mts';
import type { Event, ReceiptEntry } from '../protocol/index.mts';
import { buildRequest, type BuildRequestInput } from './build-request.mts';
import { PackExamError } from './types.mts';

/** Input of `gradeClauses`. */
type GradeClausesInput = BuildRequestInput;

/**
 * The entries the gate emitted for the asked clauses, what the job spent, and whether a reading job spent its whole
 * budget. Entries of other clauses, which a keeper's write would send through the gate again, are left out.
 */
type Graded = {
  readonly costUsd: number;
  readonly entries: ReadonlyMap<string, ReceiptEntry>;
  readonly isSpent: boolean;
};

type ReadEntriesInput = { readonly events: readonly Event[]; readonly ids: readonly string[] };

/** The newest `receipt` entry of each asked clause. */
function readEntries({ events, ids }: ReadEntriesInput): ReadonlyMap<string, ReceiptEntry> {
  const askedIds = new Set(ids);

  const pairs = events.flatMap((event): readonly (readonly [string, ReceiptEntry])[] => {
    if (event.event !== 'receipt' || !askedIds.has(event.clause)) {
      return [];
    }

    return [[event.clause, event.entry]];
  });

  return new Map(pairs);
}

type CheckResultInput = { readonly contract: string; readonly error?: { readonly code: string; readonly message: string } };

function assertSucceeded({ contract, error }: CheckResultInput): void {
  if (error === undefined) {
    return;
  }

  const message = `the job on ${JSON.stringify(contract)} failed: ${error.code}: ${error.message}`;

  throw new PackExamError({ message });
}

/** Runs the `examine` job in-process and keeps the newest entry of each asked clause. */
export async function gradeClauses(input: GradeClausesInput): Promise<Graded> {
  const request = buildRequest(input);
  const events: Event[] = [];
  const controller = new AbortController();

  function emit(event: Event): void {
    events.push(event);
  }

  const result = await handlers.examine({ emit, request, signal: controller.signal });

  assertSucceeded({ contract: input.contract.name, ...(result.error !== undefined && { error: result.error }) });

  const { costUsd } = result;
  const isSpent = input.budgetUsd > 0 && costUsd >= input.budgetUsd;
  const entries = readEntries({ events, ids: input.ids });

  return { costUsd, entries, isSpent };
}
