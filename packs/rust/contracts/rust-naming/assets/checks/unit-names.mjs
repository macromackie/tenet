/** Find each numeric limit or duration named with `timeout`, `limit` or `max` that does not end with a unit. */
import { listDeclarations, readType } from './declarations.mjs';
import { runCheck } from './lib/index.mjs';
import { UNITS, isPlural, splitWords } from './words.mjs';

const NUMERIC = new Set(['f32', 'f64', 'i128', 'i16', 'i32', 'i64', 'i8', 'isize', 'u128', 'u16', 'u32', 'u64', 'u8', 'usize']);
const LIMIT_WORDS = new Set(['limit', 'max', 'timeout']);

/**
 * The limits of one source that name no unit.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const declaration of listDeclarations({ source })) {
    const typed = readType({ code, declaration });
    const literal = declaration.init === undefined ? [] : code.slice(declaration.init[0], declaration.init[1]);
    const numeric = (typed.length === 1 && NUMERIC.has(typed[0]?.value ?? '')) || (typed.length === 0 && literal.length === 1 && literal[0]?.kind === 'number');
    const words = splitWords({ name: declaration.name });
    const last = words.at(-1) ?? '';
    const named = ['binding', 'field', 'param'].includes(declaration.kind) || (declaration.kind === 'item' && ['const', 'static'].includes(declaration.itemKind));

    if (named && numeric && words.some((word) => LIMIT_WORDS.has(word)) && !UNITS.has(last) && !isPlural({ word: last })) {
      violations.push({ label: `\`${declaration.name}\` is a numeric limit; end its name with a unit such as \`_ms\`, or give it the type \`Duration\``, offset: code[declaration.index]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
