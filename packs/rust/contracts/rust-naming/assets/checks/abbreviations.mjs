/** Find each declared name that holds a listed abbreviation as one of its words. */
import { listDeclarations } from './declarations.mjs';
import { runCheck } from './lib/index.mjs';
import { splitWords } from './words.mjs';

/** The abbreviations the clause lists, with the word to write instead. */
const ABBREVIATIONS = new Map(Object.entries({
  addr: 'address', arg: 'argument', args: 'arguments', attr: 'attribute', attrs: 'attributes', buf: 'buffer', cfg: 'config', cmd: 'command', conf: 'config', ctx: 'context', dest: 'destination', dir: 'directory', dirs: 'directories',
  err: 'error', errs: 'errors', fmt: 'format', func: 'function', idx: 'index', msg: 'message', msgs: 'messages', num: 'number', obj: 'object', param: 'parameter', params: 'parameters', pkg: 'package', prev: 'previous', ptr: 'pointer',
  req: 'request', reqs: 'requests', resp: 'response', ret: 'result', src: 'source', tmp: 'temporary', val: 'value', vals: 'values',
}));

/**
 * The names of one source that hold an abbreviation.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const declaration of listDeclarations({ source }).filter((found) => !found.fixed)) {
    const word = splitWords({ name: declaration.name }).find((found) => ABBREVIATIONS.has(found));

    if (word !== undefined) {
      violations.push({ label: `\`${declaration.name}\` holds the abbreviation \`${word}\`; write \`${ABBREVIATIONS.get(word)}\``, offset: source.code[declaration.index]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
