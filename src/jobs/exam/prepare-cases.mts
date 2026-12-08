/** Making sure a clause has current exam cases, asking the examiner for new ones when needed. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Effect, Option, Result } from 'effect';
import { readContractPath } from '../../cases/index.mts';
import { type AgentFailure, type CasesFile, type Event, isPackOwned, type Reason } from '../../protocol/index.mts';
import { buildCutEvent } from './build-cut-event.mts';
import { readCasesFile } from './read-cases-file.mts';
import { runTraced } from '../trace/index.mts';
import type { ClauseWork } from './types.mts';

/** Input of `prepareCases`. */
type PrepareCasesInput = { readonly work: ClauseWork };

/** The cases of an exam, and the `wrote` event when they were just written. */
type Prepared = { readonly cases: CasesFile; readonly events: readonly Event[] };

/** Why a clause has no cases: `cut` when the budget stopped them, else none, and `why` in words. */
type Missing = { readonly cut: Option.Option<Reason>; readonly why: string };

/** The exam of a clause with no cases: why it was cut short, if it was, and the event that reports it. */
type Unprepared = { readonly cut: Option.Option<Reason>; readonly events: readonly Event[] };

/** Cases the budget stopped. */
const SPENT = { cut: Option.some<Reason>('budget'), why: 'the budget was spent before the exam cases were written' } as const satisfies Missing;

/** Cases with no model to write them. */
const NO_MODEL = { cut: Option.none(), why: 'writing exam cases needs a model' } as const satisfies Missing;

/** Cases a pack did not ship. */
const PACK_MISSING = { cut: Option.none(), why: 'the pack ships no current cases for this clause' } as const satisfies Missing;

/** The cut of cases the examiner did not write because the budget was spent. */
const BUDGET_CUT = Option.some<Reason>('budget');

/** At most this many existing cases are inspected concurrently for staleness. */
const INSPECT_CONCURRENCY = 4;

/** Input of `hasStaleCase`. */
type HasStaleCaseInput = { readonly cases: CasesFile; readonly work: ClauseWork };

/** Tells whether any case's edits no longer apply to the project. */
async function hasStaleCase({ cases, work }: HasStaleCaseInput): Promise<boolean> {
  const inspecting = Effect.forEach(cases.cases, (exam) => Effect.promise(async () => await work.gate.inspectCase({ case: exam })), { concurrency: INSPECT_CONCURRENCY });
  const statuses = await Effect.runPromise(inspecting);

  return statuses.includes('stale');
}

/** Input of `writeNewCases`. */
type WriteNewCasesInput = { readonly path: string; readonly work: ClauseWork };

/** The indent of a written cases file. */
const JSON_INDENT = 2;

/** Input of `saveCases`. */
type SaveCasesInput = { readonly cases: CasesFile; readonly path: string };

/** Writes a cases file, creating its folder. */
async function saveCases({ cases, path }: SaveCasesInput): Promise<void> {
  const folder = dirname(path);
  const text = JSON.stringify(cases, null, JSON_INDENT);

  await mkdir(folder, { recursive: true });
  await writeFile(path, `${text}\n`);
}

/** Input of `failExaminer`. */
type FailExaminerInput = { readonly failure: AgentFailure };

/** The failure of cases the examiner did not write, cut by the budget when the budget stopped it. */
function failExaminer({ failure }: FailExaminerInput): Result.Result<never, Missing> {
  const cut = Option.filter(BUDGET_CUT, () => failure.kind === 'budget');

  return Result.fail({ cut, why: `the examiner wrote no cases: ${failure.message}` });
}

/**
 * Asks the examiner for new cases and writes them. A failure says why there is no exam, and that the budget cut it
 * when the budget was spent before or while the examiner wrote.
 */
async function writeNewCases({ path, work }: WriteNewCasesInput): Promise<Result.Result<CasesFile, Missing>> {
  const { clause, contract, ports } = work;

  if (Option.isNone(ports.models)) {
    return Result.fail(NO_MODEL);
  }

  if (ports.models.value.budget.isSpent()) {
    return Result.fail(SPENT);
  }

  const written = await ports.models.value.examiner.writeCases({ clause, contract });

  if ('kind' in written) {
    return failExaminer({ failure: written });
  }

  await saveCases({ cases: written, path });

  return Result.succeed(written);
}

/** Input of `isCurrentCases`. */
type IsCurrentCasesInput = { readonly existing: Option.Option<CasesFile>; readonly work: ClauseWork };

/** Tells whether the cases exist and none of them is stale. */
async function isCurrentCases({ existing, work }: IsCurrentCasesInput): Promise<boolean> {
  if (Option.isNone(existing)) {
    return false;
  }

  const isStale = await hasStaleCase({ cases: existing.value, work });

  return !isStale;
}

/** Input of `findCases`. */
type FindCasesInput = PrepareCasesInput;

/**
 * Reads the clause's cases. When the file is missing or a case is stale, the examiner writes new cases, the file is
 * written and a `wrote` event is returned. A pack contract the project has not edited is examined on the tree cases
 * its pack shipped in `assets/cases/`, and is never sent to the examiner.
 */
async function findCases({ work }: FindCasesInput): Promise<Result.Result<Prepared, Missing>> {
  const relative = `${work.contract.dir}/assets/cases/${work.clause.id}.json`;
  const path = readContractPath({ contract: work.contract, path: `assets/cases/${work.clause.id}.json`, root: work.ports.root });
  const existing = await readCasesFile({ path });
  const isReady = await isCurrentCases({ existing, work });

  if (isReady && Option.isSome(existing)) {
    return Result.succeed({ cases: existing.value, events: [] });
  }

  if (isPackOwned({ contract: work.contract })) {
    return Result.fail(PACK_MISSING);
  }

  const written = await writeNewCases({ path, work });

  return Result.map(written, (cases): Prepared => ({ cases, events: [{ event: 'wrote', path: relative }] }));
}

/** Input of `reportMissing`. */
type ReportMissingInput = { readonly missing: Missing; readonly work: ClauseWork };

/** A clause with no cases is cut short with its reason when the budget stopped them, or gets a `progress` event saying why. */
function reportMissing({ missing, work }: ReportMissingInput): Unprepared {
  const { cut, why } = missing;
  const clause = work.clause.id;
  const contract = work.contract.name;

  if (Option.isSome(cut)) {
    return { cut, events: [buildCutEvent({ clause, contract, reason: cut.value })] };
  }

  return { cut, events: [{ clause, contract, event: 'progress', text: why }] };
}

/**
 * Finds or writes the clause's cases, as `findCases` says. A clause whose cases the budget stopped is cut short with
 * reason `budget`. Any other clause with no cases gets a `progress` event saying why it cannot be examined.
 */
export async function prepareCases({ work }: PrepareCasesInput): Promise<Result.Result<Prepared, Unprepared>> {
  async function runCases(): Promise<Result.Result<Prepared, Missing>> {
    return await findCases({ work });
  }

  const found = await runTraced({
    attributes: { clause: work.clause.id, contract: work.contract.name },
    name: 'cases',
    run: runCases,
  });

  return Result.mapError(found, (missing) => reportMissing({ missing, work }));
}
