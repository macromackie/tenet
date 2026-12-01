/** Find each call, `new` expression or `await` inside the arguments of another call or `new` expression. */
import { JSX_KINDS, findFunctions, runCheck } from './lib/index.mjs';
import { isCallParen, listParameterLists } from './call-parens.mjs';

/** Schema and error files nest builders by design, such as `Schema.Array(Schema.String)`. */
const BUILDER_FILE = /(?:^|\/)(?:errors|schemas)\.(?:ts|tsx|mts|cts)$/u;

/**
 * The index of the `(` that a `new` or `await` operand opens, so the call is counted once with it.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, parameterLists: ReadonlySet<number> }} input
 * @returns {number}
 */
function findOperandCall({ code, index, parameterLists }) {
  let at = index + 1;

  while (code[at] !== undefined && (code[at].kind === 'identifier' || ['.', '?.', 'new'].includes(code[at].value))) {
    at += 1;
  }

  return isCallParen({ code, index: at, parameterLists }) ? at : -1;
}

/**
 * The call parentheses of a chain that is one whole argument from `start` to `end`, such as
 * `Effect.map(read)` or `a().b()`, or none when the argument is not a call chain.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, parameterLists: ReadonlySet<number>, partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {readonly number[]}
 */
function readChainCalls({ code, end, parameterLists, partners, start }) {
  const calls = [];
  let at = ['await', 'new', 'yield'].includes(code[start]?.value ?? '') ? end : start;

  while (at < end && (code[at]?.kind === 'identifier' || ['.', '?.'].includes(code[at]?.value ?? ''))) {
    at += 1;

    while (at < end && ['(', '['].includes(code[at]?.value ?? '')) {
      calls.push(at);
      at = (partners.get(at) ?? end) + 1;
    }
  }

  const isCall = at === end && calls.length > 0 && code[end - 1]?.value === ')';

  return isCall ? calls.filter((index) => isCallParen({ code, index, parameterLists })) : [];
}

/**
 * The call parentheses that are a whole argument of `pipe(...)` or `.pipe(...)`. Each step of a
 * pipe may be one call, and that call's own arguments follow the clause.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], parameterLists: ReadonlySet<number>, partners: ReadonlyMap<number, number> }} input
 * @returns {ReadonlySet<number>}
 */
function listPipeSteps({ code, parameterLists, partners }) {
  const steps = new Set();

  for (const index of code.keys()) {
    const close = partners.get(index) ?? index;

    if (code[index - 1]?.value !== 'pipe' || !isCallParen({ code, index, parameterLists })) {
      continue;
    }

    let start = index + 1;

    for (let at = start; at <= close; at += 1) {
      if (at === close || code[at]?.value === ',') {
        for (const step of readChainCalls({ code, end: at, parameterLists, partners, start })) {
          steps.add(step);
        }

        start = at + 1;
      } else if (['(', '[', '{'].includes(code[at]?.value ?? '')) {
        at = partners.get(at) ?? at;
      }
    }
  }

  return steps;
}

/**
 * The nested calls of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const functions = findFunctions({ source });
  const parameterLists = listParameterLists({ functions });
  const covered = new Set(code.flatMap((token, index) => (token.kind === 'identifier' && ['await', 'new'].includes(token.value) ? [findOperandCall({ code, index, parameterLists })] : [])));
  const steps = listPipeSteps({ code, parameterLists, partners });
  const reported = new Map();

  for (const index of code.keys()) {
    const close = partners.get(index);

    if (!isCallParen({ code, index, parameterLists }) || close === undefined) {
      continue;
    }

    for (let at = index + 1; at < close; at += 1) {
      const skipped = functions.find((found) => found.open === at && found.end > at);

      if (skipped !== undefined) {
        at = skipped.end - 1;
        continue;
      }

      // A JSX expression starts a fresh count, as a function does.
      if (code[at]?.value === '{' && JSX_KINDS.has(code[at - 1]?.kind ?? '')) {
        at = partners.get(at) ?? at;
        continue;
      }

      const nested = code[at];

      if ((nested?.value === 'new' || nested?.value === 'await') && nested.kind === 'identifier') {
        reported.set(nested.start, nested.value);
      } else if (isCallParen({ code, index: at, parameterLists }) && !covered.has(at) && !steps.has(at)) {
        reported.set(code[at - 1]?.start ?? nested?.start ?? 0, `${code[at - 1]?.value ?? ''}()`);
      }
    }
  }

  return [...reported.entries()].map(([offset, name]) => ({ label: `\`${name}\` runs inside the arguments of another call; bind its result to a name first`, offset }));
}

await runCheck({ inspect, skip: (file) => BUILDER_FILE.test(file) });
