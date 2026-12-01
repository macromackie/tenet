/** The first failed case of every clause that did not pass, with its kind and the answers given on it. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option, Result, Schema } from 'effect';
import { isExpectedAnswer } from '../gate/index.mts';
import { CasesFile, type ExamResult } from '../protocol/index.mts';
import type { ClauseResult, ContractResult } from './types.mts';

/** The first case a clause's exam failed: its name, its kind and the answers given on it. */
export type FailedCase = { readonly got: readonly string[]; readonly kind: string; readonly name: string };

/** One clause that did not pass, for the report. `case` is none when no exam case failed, such as a stale entry. */
export type Failure = {
  readonly case: Option.Option<FailedCase>;
  readonly clause: string;
  readonly contract: string;
  readonly pack: string;
  readonly problem: string;
};

/** Input of `readFailures`. */
type ReadFailuresInput = { readonly contracts: readonly ContractResult[] };

const CasesText = Schema.fromJsonString(CasesFile);
const decodeCases = Schema.decodeUnknownResult(CasesText, { onExcessProperty: 'error' });

/** Failures are read one at a time, in report order. */
const READ_CONCURRENCY = 1;

type ReadFailedCaseInput = { readonly folder: string; readonly result: ClauseResult };

type ReadFailureInput = ReadFailedCaseInput & { readonly contract: ContractResult['contract']; readonly problem: string };

type ReadProblemInput = { readonly result: ClauseResult };

/** Input of `readResults`: one clause result, as for `readProblem`. */
type ReadResultsInput = ReadProblemInput;

/** The exam results of an entry, none when there is no entry or no exam. */
function readResults({ result }: ReadResultsInput): readonly ExamResult[] {
  const exam = Option.flatMap(result.entry, (entry) => Option.fromUndefinedOr(entry.exam));
  const results = Option.map(exam, (found) => found.results);

  return Option.getOrElse(results, () => []);
}

type ReadCaseKindInput = { readonly clause: string; readonly folder: string; readonly name: string };

/** The kind the shipped cases file gives a case. */
async function readCaseKind({ clause, folder, name }: ReadCaseKindInput): Promise<string> {
  const path = join(folder, 'assets/cases', `${clause}.json`);
  const text = await readFile(path, 'utf-8');
  const decoded = decodeCases(text);
  const cases = Result.getOrThrow(decoded);

  return cases.cases.find((one) => one.name === name)?.kind ?? 'unknown';
}

/** The first case the clause's exam failed, with the kind its shipped cases file gives it. */
async function readFailedCase({ folder, result }: ReadFailedCaseInput): Promise<Option.Option<FailedCase>> {
  const results = readResults({ result });
  const found = results.find((one) => !isExpectedAnswer({ result: one }));
  const failed = Option.fromUndefinedOr(found);

  if (Option.isNone(failed)) {
    return Option.none();
  }

  const kind = await readCaseKind({ clause: result.clause.id, folder, name: failed.value.case });

  return Option.some({ got: failed.value.got, kind, name: failed.value.case });
}

/** One failure for the report. */
async function readFailure({ contract, folder, problem, result }: ReadFailureInput): Promise<Failure> {
  const failed = await readFailedCase({ folder, result });

  return { case: failed, clause: result.clause.id, contract: contract.name, pack: contract.pack.name, problem };
}

/** The clause with its problem, or nothing when it passed. */
function readProblem({ result }: ReadProblemInput): readonly { readonly problem: string; readonly result: ClauseResult }[] {
  const named = Option.map(result.problem, (problem) => ({ problem, result }));

  return Option.toArray(named);
}

/** Every clause with a problem, in pack, contract and document order. */
export async function readFailures({ contracts }: ReadFailuresInput): Promise<readonly Failure[]> {
  const failing = contracts.flatMap(({ contract, results }) => results.flatMap((result) => readProblem({ result })).map((found) => ({ ...found, contract })));

  async function readOne(input: (typeof failing)[number]): Promise<Failure> {
    return await readFailure({ ...input, folder: input.contract.folder });
  }

  const reading = Effect.forEach(failing, (input) => Effect.promise(async () => await readOne(input)), { concurrency: READ_CONCURRENCY });

  return await Effect.runPromise(reading);
}
