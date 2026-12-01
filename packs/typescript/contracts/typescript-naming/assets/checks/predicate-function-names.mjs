/** Find each function that returns `boolean` and whose name has no predicate prefix. */
import { findFunctions, readFunctionName, runCheck, splitWords } from './lib/index.mjs';
import { PREDICATE_PREFIXES } from './name-words.mjs';

const BOOLEAN_RETURN = /^\s*:\s*(?:boolean|Promise\s*<\s*boolean\s*>)\s*(?:=>)?\s*$/u;

/**
 * The functions in one source that declare a boolean return type and have no predicate prefix.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, text } = source;
  const violations = [];

  for (const found of findFunctions({ source })) {
    const returnType = text.slice(code[found.close]?.end, code[found.body]?.start);
    const name = readFunctionName({ code, found });
    const [first = ''] = splitWords({ name: name?.token.value ?? '' });

    if (name !== undefined && !name.accessor && BOOLEAN_RETURN.test(returnType) && !PREDICATE_PREFIXES.has(first)) {
      violations.push({ label: `\`${name.token.value}\` returns a boolean, so start its name with a predicate prefix such as \`is\` or \`has\``, offset: name.token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
