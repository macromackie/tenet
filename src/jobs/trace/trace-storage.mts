/** AsyncLocalStorage slot propagating the active Effect `Tracer` and parent span across async/await boundaries. */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ActiveTrace } from './types.mts';

/** Active job tracer and parent span for the current async execution context. */
export const TRACE_STORAGE = new AsyncLocalStorage<ActiveTrace>();
