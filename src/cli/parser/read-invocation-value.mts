/** Reads the first value of one positional argument from a parsed CLI invocation. */
import { Option } from 'effect';
import { readInvocationValues } from './read-invocation-values.mts';
import type { Invocation } from './types.mts';

/** Input of `readInvocationValue`. */
type ReadInvocationValueInput = Readonly<{ invocation: Invocation; name: string }>;

/** Reads the first value of positional argument `name`, or `Option.none()` when absent. */
export function readInvocationValue({ invocation, name }: ReadInvocationValueInput): Option.Option<string> {
  const list = readInvocationValues({ invocation, name });

  return Option.fromNullishOr(list[0]);
}
