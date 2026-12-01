/** The components and hooks of a source, and the hook calls each makes at its own level. */
import { findFunctions, readFunctionName } from './lib/index.mjs';

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

/**
 * One component or hook, and its hook calls in order. A call inside a nested function, such as
 * an effect's callback, belongs to that function and is not listed. `calls` are indexes into
 * `source.code` of the hook names.
 * @typedef {{ readonly calls: readonly number[], readonly found: import('./lib/find-functions.mjs').FoundFunction, readonly name: string }} HookOwner
 */

const HOOK = /^use[A-Z0-9]/u;
const OWNER = /^(?:[A-Z]|use[A-Z0-9])/u;

/**
 * Tell whether the code token at `index` is the name in a hook call, such as `useState(` or
 * `React.useState(`.
 * @param {{ code: readonly Token[], index: number }} input
 * @returns {boolean}
 */
export function isHookCall({ code, index }) {
  const token = code[index];
  const member = code[index - 1]?.value === '.' && code[index - 2]?.value !== 'React';

  return token?.kind === 'identifier' && HOOK.test(token.value) && code[index + 1]?.value === '(' && !member;
}

/**
 * Every component and hook in a source: a function named with a capital or `use` and a capital.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly HookOwner[]}
 */
export function listHookOwners({ source }) {
  const { code } = source;
  const functions = findFunctions({ source });
  const owners = [];

  for (const found of functions) {
    const name = readFunctionName({ code, found })?.token.value ?? '';

    if (!OWNER.test(name)) {
      continue;
    }

    const nested = functions.filter((other) => other !== found && other.open > found.body && other.end <= found.end);
    const calls = [];

    for (let index = found.body; index < found.end; index += 1) {
      const inner = nested.find((other) => other.open === index);

      if (inner !== undefined) {
        index = inner.end - 1;
      } else if (isHookCall({ code, index })) {
        calls.push(index);
      }
    }

    owners.push({ calls, found, name });
  }

  return owners;
}
