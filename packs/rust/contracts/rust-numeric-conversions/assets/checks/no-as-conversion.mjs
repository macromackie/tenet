/** Find each `as` cast to a numeric type, outside `use` renames. */
import { findItems, runCheck } from './lib/index.mjs';

const NUMERIC = new Set(['f32', 'f64', 'i128', 'i16', 'i32', 'i64', 'i8', 'isize', 'u128', 'u16', 'u32', 'u64', 'u8', 'usize']);

/**
 * The numeric `as` casts in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const renames = findItems({ source }).filter((item) => item.kind === 'use');
  const violations = [];

  for (const [index, token] of code.entries()) {
    const target = code[index + 1];
    const cast = token.value === 'as' && target !== undefined && NUMERIC.has(target.value) && code[index + 2]?.value !== '::';
    const renamed = renames.some((item) => index > item.keyword && index < item.end);

    if (cast && !renamed) {
      violations.push({ label: `\`as ${target.value}\` converts without a check; use \`${target.value}::from\` or \`${target.value}::try_from\``, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
