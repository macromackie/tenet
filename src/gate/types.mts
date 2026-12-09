/** Types of the gate: its ports, its input and its result. */

import type { Option } from 'effect';
import type {
  Case,
  CasesFile,
  CheckEntry,
  CheckRun,
  Contract,
  DecideInput,
  Decision,
  ExamResult,
  FailedDecision,
  GateFeedback,
  Reason,
  ReceiptEntry,
  State,
  Tree,
} from '../protocol/index.mts';

/** The two models of an exam. The examiner wrote the cases, and the keeper answers them. */
export type Models = { readonly examiner: string; readonly keeper: string };

/** Input of a port that runs some checks of one clause on one tree. */
export type RunClauseChecksInput = { readonly checks: readonly CheckEntry[]; readonly tree: Tree };

/**
 * Runs the given checks of one clause on one tree, and returns one run per check in the same order. Calls for one
 * contract run one after another, in the order they were made, so a caller may make several at once.
 */
export type RunClauseChecks = (input: RunClauseChecksInput) => Promise<readonly CheckRun[]>;

/** How one case relates to the project: its edits apply and change something, apply and change nothing, or no longer apply. */
export type CaseStatus = 'applies' | 'stale' | 'unchanged';

/** Input of the port that inspects one case. */
export type InspectCaseInput = { readonly case: Case };

/** Says whether a case's edits still apply to the project, and whether they change any file. The cases folder answers it. */
export type InspectCase = (input: InspectCaseInput) => Promise<CaseStatus>;

/** How the project's fixed suite ended on one tree. */
export type SuiteRun = { readonly hasPassed: boolean; readonly output: string };

/** Input of the port that runs the fixed suite. */
export type RunSuiteInput = { readonly tree: Tree };

/** Runs the project's fixed suite on one tree. Calls for one contract run one after another. */
export type RunSuite = (input: RunSuiteInput) => Promise<SuiteRun>;

/** A kind an exam needs: a case that must hold, a bug, and an equivalent rewrite. */
export type NeededKind = 'bug' | 'must-hold' | 'rewrite';

/** Why the gate did not run an exam. */
export type Refusal = 'missing_kind' | 'same_models' | 'stale_case';

/** A case the gate did not count, and why. */
export type RejectedCase = { readonly name: string; readonly why: string };

/** Input of a reading: the clauses, contract and tree to decide, and the signal that cancels it once its answer no longer matters. */
export type ReadInput = DecideInput & { readonly signal: AbortSignal };

/**
 * The keeper's reading of clauses on one tree. A reading cancelled by its signal answers `unverified`. A reading cut
 * short, by the budget, a cancel or the provider, carries its failure, so it is never taken for a wrong answer.
 */
export type Read = (input: ReadInput) => Promise<readonly (Decision | FailedDecision)[]>;

/** Input of the exam of one clause. `sentence` and `casesHash` are hashes the caller computed. */
export type ExamineInput = {
  readonly cases: CasesFile;
  readonly casesHash: string;
  readonly checks: readonly CheckEntry[];
  readonly clause: string;
  readonly contract: Contract;
  readonly inspectCase: InspectCase;
  readonly models: Models;
  readonly read?: Read;
  readonly root: string;
  readonly runChecks: RunClauseChecks;
  readonly runSuite?: RunSuite;
  readonly sentence: string;
};

/** The outcome of the exam of one clause. */
export type Examined = {
  /**
   * Why the exam was cut short, when it failed only because a reading could not finish: `budget`, `no_model` or
   * `keeper_error`. Then it says nothing of the keeper, and its entry must not be recorded.
   */
  readonly cut: Option.Option<Reason>;
  readonly dropped: readonly CheckEntry[];
  readonly entry: ReceiptEntry;
  readonly feedback: readonly GateFeedback[];
  readonly refusal: Option.Option<Refusal>;
  readonly rejectedCases: readonly RejectedCase[];
};

/** One check and its run on one case. */
export type PairedRun = { readonly check: CheckEntry; readonly run: CheckRun };

/** Every candidate check's runs on one case, one list per round. */
export type CaseRuns = { readonly case: Case; readonly rounds: readonly (readonly PairedRun[])[] };

/** The cases the gate counts, the ones it rejected, and the first stale case if any. */
export type Screened = {
  readonly accepted: readonly Case[];
  readonly rejected: readonly RejectedCase[];
  readonly stale: Option.Option<Case>;
};

/** Cases that passed screening and are ready for script and reading exams. */
export type ScreenedExam = {
  readonly accepted: readonly Case[];
  readonly rejected: readonly RejectedCase[];
};

/** Input of `validateExam`: the cases and ports needed to validate them once before any exam round. */
export type ValidateExamInput = Pick<ExamineInput, 'cases' | 'contract' | 'inspectCase' | 'models' | 'root' | 'runSuite' | 'sentence'>;

/** Input of `runScriptExam`: candidate checks and already-screened cases. */
export type RunScriptExamInput = Omit<ExamineInput, 'cases' | 'inspectCase' | 'read' | 'runSuite'> & { readonly screened: ScreenedExam };

/** Outcome of examining candidate checks on screened cases, kept so a later reading exam reuses their answers. */
export type ScriptExam = {
  readonly answers: readonly ScriptAnswer[];
  readonly diagnostics?: Readonly<Record<string, string>>;
  readonly examined: Examined;
  readonly selected: Selected;
};

/** Input of `runReadingExam`: the keeper's reading graded against the screened cases and surviving script answers. */
export type RunReadingExamInput = Omit<RunScriptExamInput, 'checks' | 'runChecks'> & {
  readonly answers: readonly ScriptAnswer[];
  readonly read: Read;
  readonly selected: Selected;
};

/** Shared fields needed to build an `Examined` record from a script or reading attempt. */
export type ExamContext = {
  readonly casesHash: string;
  readonly clause: string;
  readonly contract: Contract;
  readonly models: Models;
  readonly root: string;
  readonly sentence: string;
};

/** The checks that survive the false alarm rule, the ones dropped, and what the keeper is told. */
export type Selected = {
  readonly dropped: readonly CheckEntry[];
  readonly feedback: readonly GateFeedback[];
  readonly listed: readonly CheckEntry[];
};

/**
 * The answers of one way of deciding, case by case, and whether every answer was the expected one. `cut` says why the
 * attempt was cut short when its first failed case failed only because a reading could not finish.
 */
export type Attempt = { readonly cut: Option.Option<Reason>; readonly hasPassed: boolean; readonly results: readonly ExamResult[] };

/** The states that the listed checks give one case, one per round. */
export type ScriptAnswer = { readonly case: Case; readonly states: readonly State[] };

/** The current hashes of a clause's files on disk. `files` maps every path under `assets/checks/` to its hash. */
export type IsCurrentInput = {
  readonly cases: Option.Option<string>;
  readonly entry: ReceiptEntry;
  readonly files: ReadonlyMap<string, string>;
  readonly sentence: string;
};
