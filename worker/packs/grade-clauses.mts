/** One `examine` job on some clauses of one synced pack contract, in a worker process as the CLI runs it. */
import { spawn } from 'node:child_process';
import { execPath } from 'node:process';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { Result } from 'effect';
import { decodeEvent, type Event, type ReceiptEntry } from '../protocol/index.mts';
import { buildRequest, type BuildRequestInput } from './build-request.mts';
import { PackExamError } from './types.mts';

/** Input of `gradeClauses`. `env` is the worker's whole environment, with a model key only for a reading exam. */
type GradeClausesInput = BuildRequestInput & { readonly env: Readonly<Record<string, string>> };

/**
 * The entries the gate emitted for the asked clauses, what the job spent, and whether a reading job spent its whole
 * budget. Entries of other clauses, which a keeper's write would send through the gate again, are left out.
 */
type Graded = {
  readonly costUsd: number;
  readonly entries: ReadonlyMap<string, ReceiptEntry>;
  readonly isSpent: boolean;
};

/** The worker's entry point, beside this folder. */
const WORKER = new URL('../worker.mts', import.meta.url);

type ReadEventsInput = { readonly input: Writable; readonly output: Readable };

type ReadEntriesInput = { readonly events: readonly Event[]; readonly ids: readonly string[] };

type ReadCostInput = { readonly contract: string; readonly events: readonly Event[] };

/** Reads event lines until the worker ends. Its standard input stays open until `done`, or the job would stop. */
async function readEvents({ input, output }: ReadEventsInput): Promise<readonly Event[]> {
  const lines = createInterface({ input: output });
  const events: Event[] = [];

  for await (const line of lines) {
    const parsed: unknown = JSON.parse(line);
    const decoded = decodeEvent(parsed);
    const event = Result.getOrThrow(decoded);

    events.push(event);

    if (event.event === 'done') {
      input.end();
    }
  }

  return events;
}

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

/** What the job spent, from its `done` event. A job that did not end well ends the tool. */
function readCost({ contract, events }: ReadCostInput): number {
  const done = events.find((event) => event.event === 'done');

  if (done?.event !== 'done' || !done.ok) {
    const message = `the worker did not finish the job on ${JSON.stringify(contract)}, which ended ${JSON.stringify(done)}`;

    throw new PackExamError({ message });
  }

  return done.cost_usd;
}

/** Runs the job and keeps the newest entry of each asked clause. */
export async function gradeClauses({ env, ...input }: GradeClausesInput): Promise<Graded> {
  const request = buildRequest(input);
  const child = spawn(execPath, [WORKER.pathname], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  const line = JSON.stringify(request);

  child.stdin.write(`${line}\n`);

  const events = await readEvents({ input: child.stdin, output: child.stdout });
  const costUsd = readCost({ contract: input.contract.name, events });
  const isSpent = input.budgetUsd > 0 && costUsd >= input.budgetUsd;
  const entries = readEntries({ events, ids: input.ids });

  return { costUsd, entries, isSpent };
}
