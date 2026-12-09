/** The ports the two pipelines take: everything a job needs, as values a test can replace. */
import type { Option } from 'effect';
import type { InspectCase, RunClauseChecks, RunSuite } from '../../gate/index.mts';
import type {
  AgentFailure,
  Candidate,
  CasesFile,
  Clause,
  Contract,
  Decision,
  Emit,
  Event,
  Keeper,
  RunAgent,
  RunChecks,
  RunIsolated,
  SecondReading,
  Settings,
  Tool,
} from '../../protocol/index.mts';
import type { Budget, ReserveExams } from './exam-queue/index.mts';

/** A value and the model cost spent while it was computed. */
export type Measured<Value> = { readonly costUsd: number; readonly value: Value };

/** Live reader for the model cost spent inside the current `Meter.measure` scope. */
export type MeasureScope = { readonly readSpentUsd: () => number };

/** Input of `Meter.measure`. */
export type MeasureInput<Value> = { readonly run: (scope: MeasureScope) => Promise<Value> };

/** Counts the model cost spent inside one piece of work, even while other work runs at the same time. */
export type Meter = { readonly measure: <Value>(input: MeasureInput<Value>) => Promise<Measured<Value>> };

/** Input of the second reading of a violation the keeper reported by reading. */
export type ReadSecondInput = { readonly clause: Clause; readonly contract: Contract; readonly decision: Decision };

/** Input of the second reading of a candidate bug the lead found. */
export type JudgeInput = { readonly candidate: Candidate };

/** Input of writing the cases of one clause. */
export type WriteClauseCasesInput = { readonly clause: Clause; readonly contract: Contract };

/** The examiner: it writes exam cases and is the second reader. It never runs on the keeper's model. */
export type Examiner = {
  readonly judge: (input: JudgeInput) => Promise<AgentFailure | SecondReading>;
  readonly readSecond: (input: ReadSecondInput) => Promise<AgentFailure | SecondReading>;
  readonly writeCases: (input: WriteClauseCasesInput) => Promise<AgentFailure | CasesFile>;
};

/** Input of `Models.assignKeepers`. */
export type AppointInput = { readonly contracts: readonly Contract[] };

/**
 * The parts of a job that reach a model. A job without them treats every reading as `no_model`. `runAgent` is the
 * metered agent runtime the lead runs on. `assignKeepers` gives the same models with one keeper for each of `contracts`, for
 * a job that drafts contracts or holds the fixed ones.
 */
export type Models = {
  readonly assignKeepers: (input: AppointInput) => Models;
  readonly budget: Budget;
  readonly examiner: Examiner;
  readonly keepers: ReadonlyMap<string, Keeper>;
  readonly runAgent: RunAgent;
};

/** Input of `Capture.capture`. */
export type CaptureInput<Value> = { readonly run: () => Promise<Value> };

/** A value and the events emitted through the routed emit while it was computed. */
export type Captured<Value> = { readonly events: readonly Event[]; readonly value: Value };

/**
 * Holds the events a keeper emits while some work runs, so the work can report them in its own order. Outside any
 * capture an event goes out at once.
 */
export type Capture = <Value>(input: CaptureInput<Value>) => Promise<Captured<Value>>;

/** The lead's own tools: `read` on the project, and `run` in the sandbox from the project root. */
type LeadTools = { readonly read: Tool; readonly run: Tool };

/** Input of the gate ports of one clause. */
export type BuildGateInput = { readonly clause: string; readonly contract: Contract };

/** The ports the gate needs to examine one clause. `runSuite` is none when no fixed suite is configured. */
export type GatePorts = {
  readonly inspectCase: InspectCase;
  readonly runChecks: RunClauseChecks;
  readonly runSuite: Option.Option<RunSuite>;
};

/** Input of `ReadDiff`. */
export type ReadDiffInput = { readonly contract: Contract };

/** Reads the diff of a contract's governed files against the base. None when there is no base. */
export type ReadDiff = (input: ReadDiffInput) => Promise<Option.Option<string>>;

/** Everything the decision and exam pipelines take. */
export type Ports = {
  /** Builds the gate's ports for one clause. */
  readonly buildGate: (input: BuildGateInput) => GatePorts;
  /** Holds the keepers' events while a piece of work runs. */
  readonly capture: Capture;
  /** Sends one event to the CLI. */
  readonly emit: Emit;
  /** Waits until all events emitted so far have been applied to disk by the engine event queue. */
  readonly flushEvents?: () => Promise<void>;
  /** True once a `--time-limit` job enters its wrap-up window and should finish in-flight work instead of starting new work. */
  readonly isWrapUp?: () => boolean;
  /** The lead's tools. */
  readonly lead: LeadTools;
  /** How many contracts are worked on at once. */
  readonly maxParallelContracts: number;
  /** Counts the model cost of each clause. */
  readonly meter: Meter;
  /** The keepers, the examiner and the budget, or none when no model can be called. */
  readonly models: Option.Option<Models>;
  /** Reads the diff a keeper is given. */
  readonly readDiff: ReadDiff;
  /** Takes places in the job's one queue of clause exams, which the budget admits one clause at a time. */
  readonly reserveExams: ReserveExams;
  /** The project root on the host. */
  readonly root: string;
  /** Runs the listed checks of a contract's clauses. */
  readonly runChecks: RunChecks;
  /** The job's sandbox, which leaves the state directory out of every view but for its private contract folders. */
  readonly runIsolated: RunIsolated;
  /** The job's settings. */
  readonly settings: Settings;
  /** Aborts when the CLI asks the job to stop. */
  readonly signal: AbortSignal;
  /** The state directory, which no tool may see. */
  readonly stateDirectory: string;
};

/** The model cost and request count of a job so far. */
export type Spend = { readonly costUsd: number; readonly requests: number };
