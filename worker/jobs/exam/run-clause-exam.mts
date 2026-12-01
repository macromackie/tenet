/** The exam pipeline of one clause: cases, sharpening, the gate, and at most two more rounds on its feedback. */
import { Option, Result } from 'effect';
import type { Examined } from '../../gate/index.mts';
import { type CasesFile, type CheckEntry, type Event, type GateFeedback, isPackOwned, type ProposedCheck, type Reason, type ReceiptEntry } from '../../protocol/index.mts';
import type { Captured } from '../ports/index.mts';
import { prepareCases } from './prepare-cases.mts';
import { type ExamOutcome, removeOrphanChecks } from './remove-orphan-checks.mts';
import { removeUnneededChecks } from './remove-unneeded-checks.mts';
import { NOTHING_PROPOSED, type Sharpened, requestChecks } from './request-checks.mts';
import { runGate } from './run-gate.mts';
import type { ClauseWork } from './types.mts';

/** How many more times the keeper may sharpen on the gate's feedback after a failed exam. */
const EXTRA_ROUNDS = 2;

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

/**
 * Input of `runRounds`. `proposed` holds every check the keeper proposed so far, with the files each needs, and
 * `existingPaths` the check files on disk before the contract's exams started.
 */
type RunRoundsInput = {
  readonly cases: CasesFile;
  readonly checks: readonly CheckEntry[];
  readonly events: readonly Event[];
  readonly existingPaths: ReadonlySet<string>;
  readonly proposed: readonly ProposedCheck[];
  readonly round: number;
  readonly shouldSharpen: boolean;
  readonly work: ClauseWork;
};

/** The last exam of a clause and the events of every round. */
type Rounds = { readonly events: readonly Event[]; readonly examined: Examined };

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
async function requestFirstChecks({ feedback, shouldSharpen, work }: RequestFirstChecksInput): Promise<Captured<Sharpened>> {
  if (!shouldSharpen) {
    return { events: [], value: NOTHING_PROPOSED };
  }

  async function requestFirst(): Promise<Sharpened> {
    const own = feedback.filter((entry) => entry.clause === work.clause.id);

    return await requestChecks({ feedback: own, work });
  }

  return await work.ports.capture({ run: requestFirst });
}

/** Input of `isFinal`. */
type IsFinalInput = Pick<RunRoundsInput, 'round' | 'shouldSharpen' | 'work'> & { readonly examined: Examined };

/**
 * An exam ends the rounds when it passed, gave no feedback, may not sharpen again, was cut short, or the job was
 * cancelled.
 */
function isFinal({ examined, round, shouldSharpen, work }: IsFinalInput): boolean {
  const isPassed = examined.entry.exam?.passed === true || examined.feedback.length === 0;
  const isOver = round >= EXTRA_ROUNDS || work.ports.signal.aborted || Option.isSome(examined.cut);

  return isPassed || isOver || !shouldSharpen;
}

/** Input of `readNeededPaths`. `checks` are the checks the next round examines. */
type ReadNeededPathsInput = { readonly checks: readonly CheckEntry[]; readonly proposed: readonly ProposedCheck[] };

/**
 * The paths under `assets/` that the next round's checks need: the files the keeper named when it proposed each. A
 * check's `files` cannot say, because the gate fills it with every file under `assets/checks/`.
 */
function readNeededPaths({ checks, proposed }: ReadNeededPathsInput): ReadonlySet<string> {
  const examinedRuns = checks.map((check) => JSON.stringify(check.run));
  const runs = new Set(examinedRuns);

  function isExamined(check: ProposedCheck): boolean {
    const key = JSON.stringify(check.run);

    return runs.has(key);
  }

  const kept = proposed.filter((check) => isExamined(check));
  const needed = kept.flatMap((check) => check.files);

  return new Set(needed);
}

/** Input of `requestNextRound`: the rounds so far, the gate's exam of the last one, and the keeper's events during it. */
type RequestNextRoundInput = { readonly examined: Examined; readonly held: readonly Event[]; readonly input: RunRoundsInput };

/**
 * Examines, and while the exam fails with feedback, lets the keeper sharpen on it, at most `EXTRA_ROUNDS` more times.
 * The keeper's events during the gate and each sharpen are kept in the order they happened.
 */
async function runRounds(input: RunRoundsInput): Promise<Rounds> {
  const { cases, checks, work } = input;

  async function runOneGate(): Promise<Examined> {
    return await runGate({ cases, checks, work });
  }

  const gated = await work.ports.capture({ run: runOneGate });

  // oxlint-disable-next-line no-use-before-define -- The rounds recurse through the sharpen that follows each exam.
  return await requestNextRound({ examined: gated.value, held: gated.events, input });
}

/** Input of `runNextRound`: the rounds so far, the last exam, the events so far, and what the keeper proposed on it. */
type RunNextRoundInput = { readonly events: readonly Event[]; readonly examined: Examined; readonly input: RunRoundsInput; readonly sharpened: Sharpened };

/**
 * Examines the listed checks again with the keeper's new ones. The files of a check that failed and that no check of
 * the next round needs are removed first, so the next exam's entry never names them.
 */
async function runNextRound({ events, examined, input, sharpened }: RunNextRoundInput): Promise<Rounds> {
  const { work } = input;
  const checks = [...examined.entry.checks, ...sharpened.checks];
  const proposed = [...input.proposed, ...sharpened.proposed];
  const neededPaths = readNeededPaths({ checks, proposed });
  const kept = await removeUnneededChecks({ contract: work.contract, events, existingPaths: input.existingPaths, neededPaths, root: work.ports.root });

  return await runRounds({ ...input, checks, events: kept, proposed, round: input.round + 1 });
}

/** Ends the rounds on a final exam, or lets the keeper sharpen on its feedback and examines again. */
async function requestNextRound({ examined, held, input }: RequestNextRoundInput): Promise<Rounds> {
  const { round, shouldSharpen, work } = input;
  const events = [...input.events, ...held];

  if (isFinal({ examined, round, shouldSharpen, work })) {
    return { events, examined };
  }

  async function requestMore(): Promise<Sharpened> {
    return await requestChecks({ feedback: examined.feedback, work });
  }

  const sharpened = await work.ports.capture({ run: requestMore });

  if (sharpened.value.checks.length === 0) {
    return { events: [...events, ...sharpened.events], examined };
  }

  return await runNextRound({ events: [...events, ...sharpened.events], examined, input, sharpened: sharpened.value });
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
 * Examines one clause. Its cases are read, or written by the examiner when missing or stale. With `shouldSharpen` the
 * keeper first proposes checks, unless the clause sits its first exam on its listed checks. The gate examines the proposed and existing checks, and its receipt entry is
 * returned as a `receipt` event after the keeper's own events. An exam cut short by the budget, a cancel or the provider
 * says nothing of the keeper: the clause is reported `unverified` with that reason and its earlier entry stays. A check
 * file the keeper wrote that the kept entry does not list is removed. A clause whose cases the budget stopped is cut
 * short the same way. Any other clause that cannot be examined gets a `progress` event saying why.
 */
export async function runClauseExam({ existingPaths, feedback, isListedFirst, shouldSharpen, work }: RunClauseExamInput): Promise<ClauseExam> {
  const { clause, contract } = work;
  const prepared = await prepareCases({ work });

  if (Result.isFailure(prepared)) {
    return prepared.failure;
  }

  const { cases, events } = prepared.success;

  const before = Option.fromUndefinedOr(contract.receipt?.clauses[clause.id]);

  async function runAllRounds(): Promise<ExamOutcome> {
    const checks = contract.receipt?.clauses[clause.id]?.checks ?? [];
    const isSharpening = canSharpen({ shouldSharpen, work });
    const proposed = await requestFirstChecks({ feedback, shouldSharpen: isSharpening && !isListedFirst, work });
    const rounds = await runRounds({ cases, checks: [...checks, ...proposed.value.checks], events: [...events, ...proposed.events], existingPaths, proposed: proposed.value.proposed, round: 0, shouldSharpen: isSharpening, work });
    const { cut } = rounds.examined;
    const entry = readKeptEntry({ before, cut, entry: rounds.examined.entry });

    return { cut, entry, events: rounds.events };
  }

  const kept = await removeOrphanChecks({ contract, existingPaths, root: work.ports.root, run: runAllRounds });

  const last = readLastEvent({ clause: clause.id, contract: contract.name, kept });

  return { cut: kept.cut, events: [...kept.events, last] };
}
