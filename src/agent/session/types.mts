/** Types shared by the parts of the agent runtime. */
import type { Cause, Exit } from 'effect';
import type { AgentFailure, AgentInput, AgentUsage } from '../../protocol/index.mts';
import type { Recording } from './recording.mts';

/** A recording and the file it came from. */
export type ReplaySource = { readonly file: string; readonly recording: Recording };

/** What a job is known by while it runs. */
export type ActiveJobInput = {
  readonly maxRequests?: number;
  readonly model: string;
  readonly replay: ReplaySource | 'live';
  readonly role: AgentInput['role'];
};

/** Input of `ActiveJob.fail`. */
export type FailInput = { readonly failure: AgentFailure };

/** Input of `ActiveJob.addTurn`. */
export type AddTurnInput = { readonly usd: number; readonly usage?: AgentUsage };

/** How an abort of a job's conversation ended. It never rejects: a failed abort is carried as its exit. */
export type AbortExit = Exit.Exit<void, Cause.UnknownError>;

/** Input of `ActiveJob.bindAbort`. `abortJob` stops the job's conversation and resolves once it is idle. */
export type BindAbortInput = { readonly abortJob: () => Promise<AbortExit> };
