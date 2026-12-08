/** Asserts whether `haystack` contains `needle`. */
import { strict as assert } from 'node:assert';

/** Input of `assertTextMatch`. */
type AssertTextMatchInput = Readonly<{
  expected: boolean;
  haystack: string;
  needle: string;
}>;

/** Asserts that `haystack.includes(needle)` equals `expected`. */
export function assertTextMatch({ expected, haystack, needle }: AssertTextMatchInput): void {
  const actual = haystack.includes(needle);

  assert.equal(actual, expected);
}
