/** Find each hook call made inside a condition or loop, or after an early return. */
import { findFunctions, runCheck, splitStatements } from './lib/index.mjs';
import { listHookOwners } from './hook-calls.mjs';

const CONTROL = new Set(['do', 'for', 'if', 'switch', 'while']);
const CONDITIONAL_OPERATORS = new Set(['&&', '?', '??', '||']);

/**
 * Tell whether the call at `index` is an operand of `&&`, `||`, `??` or `?:`. The scan runs back to
 * `start`, skips each closed group, and after a comma ignores the operators of that level, because a
 * comma starts a new argument, element or property that no earlier operator of its group reaches.
 * @param {{ index: number, source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {boolean}
 */
function readsOperand({ index, source, start }) {
  const { code, partners } = source;
  let skipping = false;

  for (let at = index - 1; at >= start; at -= 1) {
    const token = code[at];
    const mate = partners.get(at);

    if (mate !== undefined && mate < at) {
      at = mate;
    } else if (mate !== undefined) {
      skipping = false;
    } else if (token?.value === ',') {
      skipping = true;
    } else if (!skipping && token?.kind === 'punctuator' && CONDITIONAL_OPERATORS.has(token.value)) {
      return true;
    }
  }

  return false;
}

/**
 * Why a hook call at `index` does not run on every render, or an empty string when it does.
 * @param {{ index: number, returned: boolean, source: import('./lib/read-source.mjs').Source, statement: { end: number, start: number } }} input
 * @returns {string}
 */
function readReason({ index, returned, source, statement }) {
  const { code } = source;
  const head = code[statement.start]?.value ?? '';

  if (returned) {
    return 'after an early return';
  }

  if (CONTROL.has(head)) {
    return head === 'if' || head === 'switch' ? 'inside a condition' : 'inside a loop';
  }

  return readsOperand({ index, source, start: statement.start }) ? 'inside a conditional expression' : '';
}

/**
 * The hook calls in one source that do not run on every render.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners, text } = source;
  const functions = findFunctions({ source });
  const violations = [];

  for (const owner of listHookOwners({ source }).filter((entry) => entry.found.bodyClose !== -1)) {
    const statements = splitStatements({ code, end: owner.found.bodyClose, partners, start: owner.found.body + 1, text });
    let returned = false;

    for (const statement of statements) {
      for (const index of owner.calls.filter((call) => call >= statement.start && call < statement.end)) {
        const reason = readReason({ index, returned, source, statement });

        if (reason !== '') {
          violations.push({ label: `\`${code[index]?.value}\` is called ${reason}, so it does not run on every render`, offset: code[index]?.start ?? 0 });
        }
      }

      const nested = functions.filter((other) => other.open >= statement.start && other.end <= statement.end);
      const exits = code.slice(statement.start, statement.end).some((token, offset) => {
        const at = statement.start + offset;

        return token.value === 'return' && !nested.some((other) => at > other.open && at < other.end);
      });

      returned ||= exits;
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
