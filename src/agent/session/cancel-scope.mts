/** The signal that cancels the agent jobs started inside one piece of work. */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AgentFailure } from '../../protocol/index.mts';

/** Holds the signal of the innermost `runCancellable`. A job started outside every one has none. */
export const cancelScope = new AsyncLocalStorage<AbortSignal>();

/** Why a job cancelled by its scope or by the runtime's close ends. */
export const CANCELLED = { kind: 'cancelled', message: 'the job was cancelled' } as const satisfies AgentFailure;
