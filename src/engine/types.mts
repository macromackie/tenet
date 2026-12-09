/** Public seam types of the in-process Tenet engine and its injectable job runner port. */
import type { Emit, Request } from '../protocol/index.mts';
import type { Report, SourceLines } from '../report/index.mts';

/** Configured model ID overrides supplied by the caller environment. */
type ModelOverrides = Readonly<{
  examiner?: string;
  keeper?: string;
  lead?: string;
}>;

/** Runtime flags and identity supplied when opening the engine. */
type RuntimeIdentity = Readonly<{
  hasModelKey: boolean;
  isAttended: boolean;
  person?: string;
  today: string;
}>;

/** Optional git, replay, sandbox, and state-directory overrides. */
type RuntimeLocations = Readonly<{
  baseRef?: string;
  replay?: string;
  sandbox?: string;
  sandboxImage?: string;
  stateDirectory?: string;
}>;

/** Process environment values supplied by the caller when opening the engine. */
export type EngineEnvironment = Readonly<RuntimeIdentity & RuntimeLocations & Readonly<{ models: ModelOverrides }>>;

/** One progress message streamed while a command runs. */
export type ProgressUpdate = Readonly<{ clause?: string; contract?: string; text: string }>;

/** Callback receiving progress updates while a command runs. */
export type ProgressSink = (update: ProgressUpdate) => void;

/** Input of `openEngine`. */
export type OpenEngineInput = Readonly<{
  budgetUsd?: number;
  environment: EngineEnvironment;
  isPrivate: boolean;
  start: string;
  timeLimitSeconds?: number;
}>;

/** Input handed to an in-process job runner. */
export type RunJobRunnerInput = Readonly<{
  allowModel: boolean;
  emit: Emit;
  environment: EngineEnvironment;
  flushEvents?: () => Promise<void>;
  request: Request;
  signal: AbortSignal;
}>;

/** Executes one job in-process, streaming events (including the terminal `done` event) via `emit`. */
export type JobRunner = (input: RunJobRunnerInput) => Promise<void>;

/** Input of `openEngineWithRunner`. */
export type OpenEngineWithRunnerInput = OpenEngineInput & Readonly<{ runner: JobRunner }>;

/** Input of `Engine.answer`. */
export type AnswerInput = Readonly<{ key: string; question: string; signal: AbortSignal; sink: ProgressSink }>;

/** Input of `Engine.check`. */
export type CheckInput = Readonly<{
  includeAll: boolean;
  signal: AbortSignal;
  sink: ProgressSink;
  targets: readonly string[];
}>;

/** Input of `Engine.readSources`. */
export type ReadSourcesInput = Readonly<{ report: Report }>;

/** Input of `Engine.require`. */
export type RequireInput = Readonly<{ path?: string; sentence: string; signal: AbortSignal; sink: ProgressSink }>;

/** Input of `Engine.runAsk`. */
export type AskInput = Readonly<{ contract: string; question?: string; signal: AbortSignal; sink: ProgressSink }>;

/** Input of `Engine.runFix`. */
export type FixInput = Readonly<{ signal: AbortSignal; sink: ProgressSink; target?: string }>;

/** Input of `Engine.runImprove` and `Engine.scan`. */
export type SurveyInput = Readonly<{
  includeAll: boolean;
  paths: readonly string[];
  signal: AbortSignal;
  sink: ProgressSink;
}>;

/** One opened project and every command Tenet runs on it. */
export type Engine = Readonly<{
  answer: (input: AnswerInput) => Promise<Report>;
  check: (input: CheckInput) => Promise<Report>;
  listQuestions: () => Promise<Report>;
  readSources: (input: ReadSourcesInput) => Promise<SourceLines>;
  require: (input: RequireInput) => Promise<Report>;
  runAsk: (input: AskInput) => Promise<Report>;
  runFix: (input: FixInput) => Promise<Report>;
  runHome: () => Promise<Report>;
  runImprove: (input: SurveyInput) => Promise<Report>;
  scan: (input: SurveyInput) => Promise<Report>;
}>;
