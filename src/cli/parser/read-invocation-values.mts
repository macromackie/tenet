/** Reads all values of one positional argument from a parsed CLI invocation. */
import type { Invocation } from './types.mts';

/** Input of `readInvocationValues`. */
type ReadInvocationValuesInput = Readonly<{ invocation: Invocation; name: string }>;

/** Reads all values of positional argument `name`, in order. */
export function readInvocationValues({ invocation, name }: ReadInvocationValuesInput): readonly string[] {
  return invocation.values.get(name) ?? [];
}
