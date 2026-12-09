/** Examining again the clauses whose entries no longer match the check files on disk. */
import { Result } from 'effect';
import { readAssetHashes, readContractPath } from '../../cases/index.mts';
import { type CheckEntry, type Clause, type Contract, type Event, hasCurrentCheckFiles } from '../../protocol/index.mts';
import type { AdmitExamInput, ExamPlace, Ports, Refusal } from '../ports/index.mts';
import { applyReceipts } from './apply-receipts.mts';
import { runExamsTogether } from './run-exams-together.mts';

/**
 * Input of `runRewrittenExam`. `events` are the events of the job on this contract so far, whose `receipt` events
 * are the newest entries. `previousHashes` maps each check file to its hash before the contract's exams started.
 */
type RunRewrittenExamInput = {
  readonly contract: Contract;
  readonly events: readonly Event[];
  readonly ports: Ports;
  readonly previousHashes: ReadonlyMap<string, string>;
};

/** Input of `isSameFiles`. */
type IsSameFilesInput = { readonly fileHashes: ReadonlyMap<string, string>; readonly recordedHashes: ReadonlyMap<string, string> };

/** Whether two full directory hash maps are identical. */
function isSameFiles({ fileHashes, recordedHashes }: IsSameFilesInput): boolean {
  const entries = [...recordedHashes.entries()];

  return entries.length === fileHashes.size && entries.every(([path, hash]) => fileHashes.get(path) === hash);
}

/** Input of `listStale`. */
type ListStaleInput = { readonly contract: Contract; readonly fileHashes: ReadonlyMap<string, string> };

/** The clauses whose newest entry lists checks whose own files (or shared `checks/lib/` helpers) changed on disk. */
function listStale({ contract, fileHashes }: ListStaleInput): readonly Clause[] {
  return contract.clauses.filter((clause) => {
    const checks: readonly CheckEntry[] = contract.receipt?.clauses[clause.id]?.checks ?? [];

    return checks.length > 0 && !checks.every((check) => hasCurrentCheckFiles({ actualHashes: fileHashes, recorded: check.files }));
  });
}

/** Input of `admitAtOnce`. */
type AdmitAtOnceInput<Value> = AdmitExamInput<Value>;

/**
 * Starts an exam again at once. A clause examined again is part of the exam the queue already admitted, and asks no
 * model when its checks settle it, so it takes no place in the queue.
 */
async function admitAtOnce<Value>({ run }: AdmitAtOnceInput<Value>): Promise<Result.Result<Value, Refusal>> {
  const value = await run();

  return Result.succeed(value);
}

/** Input of `runStaleExams`. `contract` carries the newest entries, and `fileHashes` the check files on disk now. */
type RunStaleExamsInput = Pick<RunRewrittenExamInput, 'contract' | 'ports'> & { readonly fileHashes: ReadonlyMap<string, string> };

/** Examines again, at once and without sharpening, every clause whose newest entry records other check files. */
async function runStaleExams({ contract, fileHashes, ports }: RunStaleExamsInput): Promise<readonly Event[]> {
  const stale = listStale({ contract, fileHashes });
  const places = stale.map((clause): ExamPlace => ({ admit: admitAtOnce, clause }));
  const existing = fileHashes.keys();
  const existingPaths = new Set(existing);
  const again = await runExamsTogether({ contract, existingPaths, feedback: [], listedFirst: [], places, ports, shouldSharpen: false });

  return again.flatMap((exam) => exam.events);
}

/**
 * A check file a keeper writes is only a proposal until the gate has examined it, and each entry records its checks'
 * scoped files plus shared `checks/lib/` helpers. Clauses are examined at the same time, so a write or a removal by one
 * clause can land after another clause's exam recorded those files. When the files on disk differ from `previousHashes`,
 * every clause whose newest entry no longer matches its recorded files or `checks/lib/` is examined again without
 * sharpening, while unaffected clauses are left alone. A script exam asks no model. Returns the events of those exams,
 * or none when the files did not change.
 */
export async function runRewrittenExam({ contract, events, ports, previousHashes }: RunRewrittenExamInput): Promise<readonly Event[]> {
  const assets = readContractPath({ contract, path: 'assets', root: ports.root });
  const fileHashes = await readAssetHashes({ assets, folders: ['checks'] });

  if (isSameFiles({ fileHashes, recordedHashes: previousHashes })) {
    return [];
  }

  const current = applyReceipts({ contract, events });

  return await runStaleExams({ contract: current, fileHashes, ports });
}
