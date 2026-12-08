/** Asserts that an `Option` holds the expected value. */
import { strict as assert } from 'node:assert';
import { Option } from 'effect';

/** Input of `assertOptionValue`. */
type AssertOptionValueInput<Value> = Readonly<{
  actual: Option.Option<Value>;
  expected: Value;
}>;

/** Asserts that `actual` is `Option.some(expected)`. */
export function assertOptionValue<Value>({ actual, expected }: AssertOptionValueInput<Value>): void {
  const wrapped = Option.some(expected);

  assert.deepEqual(actual, wrapped);
}
