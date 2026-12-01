/** Removing the check files a keeper wrote during one clause's exam that no receipt entry names. */
import type { Option } from 'effect';
import type { Contract, Event, Reason, ReceiptEntry } from '../../protocol/index.mts';
import { removeUnneededChecks } from './remove-unneeded-checks.mts';

/**
 * What one clause's exam leaves: its events in order and the clause's final receipt entry. An exam cut short records
 * nothing: `cut` says why, and `entry` is the entry the clause had before, whose check files stay.
 */
export type ExamOutcome = { readonly cut: Option.Option<Reason>; readonly entry: ReceiptEntry; readonly events: readonly Event[] };

/**
 * Input of `removeOrphanChecks`. `run` runs the exam, sharpening included. `existingPaths` holds the paths under
 * `assets/` of the check files on disk before any exam of the contract started.
 */
type RemoveOrphanChecksInput = {
  readonly contract: Contract;
  readonly existingPaths: ReadonlySet<string>;
  readonly root: string;
  readonly run: () => Promise<ExamOutcome>;
};

/**
 * Runs one clause's exam and removes each check file the keeper wrote during it that did not exist before the
 * contract's exams and that the clause's final entry does not name, with its `wrote` event. A check that failed its
 * exam is not listed, so no receipt entry names its file, and it would stay in `assets/checks/` with nothing to run it.
 * The files of a check that failed an earlier round are removed before the next round's exam, so the final entry
 * never names them. The keeper's write tool lets only the clause whose sharpen first wrote a file in this run write it
 * again, so the files one clause wrote are its own and removing them never takes another clause's file, even while
 * the clauses are sharpened at the same time. Returns the outcome with the events left.
 */
export async function removeOrphanChecks({ contract, existingPaths, root, run }: RemoveOrphanChecksInput): Promise<ExamOutcome> {
  const outcome = await run();
  const named = outcome.entry.checks.flatMap((check) => Object.keys(check.files));
  const neededPaths = new Set(named);
  const events = await removeUnneededChecks({ contract, events: outcome.events, existingPaths, neededPaths, root });

  return { ...outcome, events };
}
