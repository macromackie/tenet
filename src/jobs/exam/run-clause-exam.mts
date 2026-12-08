/** The exam pipeline of one clause: screen cases once, sharpen scripts up to two more rounds, then qualify reading once. */
import { Option, Result } from 'effect';
import { hashBytes, hashCases, readContractPath } from '../../cases/index.mts';
import { type Examined, validateExam } from '../../gate/index.mts';
import { type CasesFile, type Contract, type Event, type GateFeedback, isPackOwned, type Reason, type ReceiptEntry } from '../../protocol/index.mts';
import { prepareCases } from './prepare-cases.mts';
import { removeUnneededChecks } from './remove-unneeded-checks.mts';
import { NOTHING_PROPOSED, type Sharpened, requestChecks } from './request-checks.mts';
import { runScriptRounds } from './run-script-rounds.mts';
import { settleClause } from './settle-clause.mts';
import type { ClauseWork, ScreenedClause } from './types.mts';

/**
 * What one clause's exam leaves: its events in order and the clause's final receipt entry. An exam cut short records
 * nothing: `cut` says why, and `entry` is the entry the clause had before, whose check files stay.
 */
type ExamOutcome = { readonly cut: Option.Option<Reason>; readonly entry: ReceiptEntry; readonly events: readonly Event[] };

/** Input of `removeOrphanChecks`. */
type RemoveOrphanChecksInput = {
  readonly contract: Contract;
  readonly existingPaths: ReadonlySet<string>;
  readonly root: string;
  readonly run: () => Promise<ExamOutcome>;
};

/**
 * Runs one clause's exam and removes each check file the keeper wrote during it that did not exist before the
 * contract's exams and that the clause's final entry does not name, with its `wrote` event.
 */
async function removeOrphanChecks({ contract, existingPaths, root, run }: RemoveOrphanChecksInput): Promise<ExamOutcome> {
  const outcome = await run();
  const named = outcome.entry.checks.flatMap((check) => Object.keys(check.files));
  const neededPaths = new Set(named);
  const events = await removeUnneededChecks({ contract, events: outcome.events, existingPaths, neededPaths, root });

  return { ...outcome, events };
}

/** Input of `readCasesHash`. */
type ReadCasesHashInput = { readonly work: ClauseWork };

/** The hash of the clause's cases file and the trees it names, which the exam records. */
async function readCasesHash({ work }: ReadCasesHashInput): Promise<string> {
  const assets = readContractPath({ contract: work.contract, path: 'assets', root: work.ports.root });
  const hashed = await hashCases({ assets, clause: work.clause.id });

  return Option.getOrThrow(hashed);
}

/** Input of `validateClause`. */
type ValidateClauseInput = { readonly cases: CasesFile; readonly work: ClauseWork };

/**
 * Validates the clause's cases once before any sharpen or exam round, running the fixed suite on rewrite cases when
 * configured. Returns the refusal `Examined` on stale cases, missing kinds, or identical models.
 */
async function validateClause({ cases, work }: ValidateClauseInput): Promise<Result.Result<ScreenedClause, Examined>> {
  const { clause, contract, gate, ports } = work;
  const casesHash = await readCasesHash({ work });
  const bytes = Buffer.from(clause.sentence, 'utf-8');
  const sentence = hashBytes({ bytes });
  const suites = Option.map(gate.runSuite, (runSuite) => ({ runSuite }));
  const suite = Option.getOrElse(suites, () => ({}));
  const screened = await validateExam({ cases, contract, inspectCase: gate.inspectCase, models: ports.settings.models, root: ports.root, sentence, ...suite });

  return Result.map(screened, (accepted) => ({ casesHash, screened: accepted, sentence }));
}

/**
 * Input of `runClauseExam`. `existingPaths` are the check files on disk before the contract's exams started, and
 * `feedback` what failed before the exam, which the first sharpen is told about the clause. With `isListedFirst` the
 * clause sits its first exam on its listed checks, and the keeper sharpens only on that exam's feedback.
 */
type RunClauseExamInput = {
  readonly existingPaths: ReadonlySet<string>;
  readonly feedback: readonly GateFeedback[];
  readonly isListedFirst: boolean;
  readonly shouldSharpen: boolean;
  readonly work: ClauseWork;
};

/** The events of one clause's exam, and why it was cut short, none when it ran to its end. */
export type ClauseExam = { readonly cut: Option.Option<Reason>; readonly events: readonly Event[] };

/** Input of `canSharpen`. */
type CanSharpenInput = Pick<RunClauseExamInput, 'shouldSharpen' | 'work'>;

/**
 * Tells whether the keeper may be asked to sharpen this clause. A pack contract the project has not edited is examined
 * from what the pack shipped: the checks its receipt entry lists, so its keeper is never asked to sharpen. An edited
 * one is the project's own.
 */
function canSharpen({ shouldSharpen, work }: CanSharpenInput): boolean {
  return shouldSharpen && !isPackOwned({ contract: work.contract });
}

/** Input of `requestFirstChecks`. */
type RequestFirstChecksInput = Omit<RunClauseExamInput, 'existingPaths' | 'isListedFirst'>;

/**
 * With `sharpen`, the keeper proposes checks before the first exam, told what failed before it on this clause, and the
 * files it writes are captured.
 */
/** Captured events and proposed checks returned by the first sharpen step. */
type CapturedSharpened = Readonly<{ events: readonly Event[]; value: Sharpened }>;

async function requestFirstChecks({ feedback, shouldSharpen, work }: RequestFirstChecksInput): Promise<CapturedSharpened> {
  if (!shouldSharpen) {
    return { events: [], value: NOTHING_PROPOSED };
  }

  async function requestFirst(): Promise<Sharpened> {
    const own = feedback.filter((entry) => entry.clause === work.clause.id);

    return await requestChecks({ feedback: own, work });
  }

  return await work.ports.capture({ run: requestFirst });
}

/** Input of `readKeptEntry`. `before` is the clause's entry before the exam, and `entry` the one the exam gave. */
type ReadKeptEntryInput = { readonly before: Option.Option<ReceiptEntry>; readonly cut: Option.Option<Reason>; readonly entry: ReceiptEntry };

/** The entry the exam leaves: its own, or for an exam cut short the entry from before, or none with no checks. */
function readKeptEntry({ before, cut, entry }: ReadKeptEntryInput): ReceiptEntry {
  if (Option.isNone(cut)) {
    return entry;
  }

  return Option.getOrElse(before, (): ReceiptEntry => ({ checks: [], sentence: entry.sentence, settled_by: 'none' }));
}

/** Input of `readLastEvent`. */
type ReadLastEventInput = { readonly clause: string; readonly contract: string; readonly kept: ExamOutcome };

/**
 * The exam's last event: its receipt entry, or for an exam cut short the clause `unverified` with the reason that is
 * true, and its earlier entry left alone.
 */
function readLastEvent({ clause, contract, kept }: ReadLastEventInput): Event {
  if (Option.isSome(kept.cut)) {
    return { by: 'none', clause, contract, cost_usd: 0, event: 'clause', findings: [], reason: kept.cut.value, state: 'unverified' };
  }

  return { clause, contract, entry: kept.entry, event: 'receipt' };
}

/**
 * Examines one clause in three stages: screen cases once, sharpen candidate scripts up to two more rounds, and qualify
 * the keeper's reading once if scripts did not settle the clause. An exam cut short by the budget, a cancel or the
 * provider reports `unverified` with that reason and leaves its earlier entry alone.
 */
export async function runClauseExam({ existingPaths, feedback, isListedFirst, shouldSharpen, work }: RunClauseExamInput): Promise<ClauseExam> {
  const { clause, contract } = work;
  const prepared = await prepareCases({ work });

  if (Result.isFailure(prepared)) {
    return prepared.failure;
  }

  const { cases, events } = prepared.success;
  const before = Option.fromUndefinedOr(contract.receipt?.clauses[clause.id]);

  async function runAllStages(): Promise<ExamOutcome> {
    const screened = await validateClause({ cases, work });

    if (Result.isFailure(screened)) {
      return { cut: screened.failure.cut, entry: readKeptEntry({ before, cut: screened.failure.cut, entry: screened.failure.entry }), events };
    }

    const checks = contract.receipt?.clauses[clause.id]?.checks ?? [];
    const isSharpening = canSharpen({ shouldSharpen, work });
    const proposed = await requestFirstChecks({ feedback, shouldSharpen: isSharpening && !isListedFirst, work });

    const scriptRounds = await runScriptRounds({
      checks: [...checks, ...proposed.value.checks],
      events: [...events, ...proposed.events],
      existingPaths,
      isListedFirst,
      proposed: proposed.value.proposed,
      round: 0,
      screened: screened.success,
      shouldSharpen: isSharpening,
      work,
    });

    const settled = await settleClause({ events: scriptRounds.events, screened: screened.success, script: scriptRounds.script, work });
    const { cut } = settled.examined;

    return { cut, entry: readKeptEntry({ before, cut, entry: settled.examined.entry }), events: settled.events };
  }

  const kept = await removeOrphanChecks({ contract, existingPaths, root: work.ports.root, run: runAllStages });
  const last = readLastEvent({ clause: clause.id, contract: contract.name, kept });

  return { cut: kept.cut, events: [...kept.events, last] };
}
