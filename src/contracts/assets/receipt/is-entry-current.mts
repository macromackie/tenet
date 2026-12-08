/** Checking whether a clause's receipt entry matches the current sentence, check scripts, and cases on disk. */
import { Option, Result } from 'effect';
import {
  type Clause,
  type ContractProblem,
  hashText,
  type ReceiptEntry,
} from '../../vocabulary/index.mts';
import { computeCasesHash } from '../cases/index.mts';
import { computeAssetHashes } from '../compute-asset-hashes.mts';
import { CHECKS_DIRECTORY } from '../constants.mts';

/** Input of `isEntryCurrent`. */
type IsEntryCurrentInput = Readonly<{
  clause: Clause;
  directory: string;
  entry: ReceiptEntry;
  root: string;
}>;

type MapsEqualInput = Readonly<{ actualHashes: ReadonlyMap<string, string>; recorded: Readonly<Record<string, string>> }>;

function isSameFileHashes({ actualHashes, recorded }: MapsEqualInput): boolean {
  const entries = Object.entries(recorded);

  if (entries.length !== actualHashes.size) {
    return false;
  }

  return entries.every(([path, hash]) => actualHashes.get(path) === hash);
}

type CheckExamCasesInput = Readonly<{
  clauseId: string;
  directory: string;
  entry: ReceiptEntry;
  root: string;
}>;

async function isExamCasesCurrent({
  clauseId,
  directory,
  entry,
  root,
}: CheckExamCasesInput): Promise<Result.Result<boolean, ContractProblem>> {
  if (entry.exam === undefined) {
    return Result.succeed(true);
  }

  const casesHash = await computeCasesHash({ clause: clauseId, directory, root });

  if (Result.isFailure(casesHash)) {
    return Result.fail(casesHash.failure);
  }

  const matchesCases = Option.isSome(casesHash.success) && casesHash.success.value === entry.exam.cases;

  return Result.succeed(matchesCases);
}

/**
 * Tells whether `entry` is current for `clause` under `<directory>`: its `sentence` hash, every check's `files`
 * map against all files under `assets/checks/`, and its exam's `cases` hash must all match disk.
 */
export async function isEntryCurrent({
  clause,
  directory,
  entry,
  root,
}: IsEntryCurrentInput): Promise<Result.Result<boolean, ContractProblem>> {
  const sentenceHash = hashText({ text: clause.sentence });

  if (entry.sentence !== sentenceHash) {
    return Result.succeed(false);
  }

  const checks = await computeAssetHashes({ directory, folders: [CHECKS_DIRECTORY], root });

  if (Result.isFailure(checks)) {
    return Result.fail(checks.failure);
  }

  const allChecksMatch = entry.checks.every((check) =>
    isSameFileHashes({ actualHashes: checks.success, recorded: check.files }),
  );

  if (!allChecksMatch) {
    return Result.succeed(false);
  }

  return await isExamCasesCurrent({ clauseId: clause.id, directory, entry, root });
}
