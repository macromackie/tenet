/** Running work whose agent jobs a signal can cancel. */
import { Option } from 'effect';
import { cancelScope } from './session/index.mts';

/** Input of `runCancellable`. */
type RunCancellableInput<Value> = { readonly run: () => Promise<Value>; readonly signal: AbortSignal };

/**
 * Runs `run` so that every agent job it starts, however deep, ends as `cancelled` once `signal` aborts: a job not yet
 * started never starts, and a running one stops. A scope inside another is cancelled by either signal.
 */
export async function runCancellable<Value>({ run, signal }: RunCancellableInput<Value>): Promise<Value> {
  const found = cancelScope.getStore();
  const outer = Option.fromUndefinedOr(found);
  const signals = [...Option.toArray(outer), signal];
  const combined = AbortSignal.any(signals);

  return await cancelScope.run(combined, run);
}
