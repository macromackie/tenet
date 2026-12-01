/** Find each `#[ignore]`, and each `ignore` inside `cfg_attr`, that gives no reason string. */
import { findAttributes, runCheck } from './lib/index.mjs';

const REASON = /^[a-z]*#*"(?<text>.*)"#*$/su;

/**
 * Tell whether the `ignore` at `index` is followed by `= "reason"` with a reason that is not blank.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number }} input
 * @returns {boolean}
 */
function hasReason({ code, index }) {
  const literal = code[index + 2];

  return code[index + 1]?.value === '=' && literal?.kind === 'string' && (REASON.exec(literal.value)?.groups?.text ?? '').trim() !== '';
}

/**
 * The ignores of one source that name no reason.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const attribute of findAttributes({ source })) {
    const bare = attribute.name === 'ignore';
    const conditional = attribute.name === 'cfg_attr';
    const start = attribute.open + (conditional ? 3 : 1);

    for (let index = start; index < attribute.close; index += 1) {
      const top = bare ? index === start : code[index - 1]?.value === ',';
      const ignored = (bare || conditional) && code[index]?.value === 'ignore' && top;

      if (ignored && !hasReason({ code, index })) {
        violations.push({ label: '`ignore` names no reason; write `ignore = "why it is skipped"`', offset: code[index]?.start ?? attribute.start });
      }

      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return violations;
}

await runCheck({ inspect });
