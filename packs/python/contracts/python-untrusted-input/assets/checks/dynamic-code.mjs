/** Find each call of `eval`, `exec` or `compile`, each call of `os.system`, and each `subprocess` call with `shell=True`. */
import { findDefinitions, runCheck, splitArguments } from './lib/index.mjs';
import { readCalls } from './read-calls.mjs';

const BUILTINS = new Set(['builtins.compile', 'builtins.eval', 'builtins.exec', 'compile', 'eval', 'exec']);

/**
 * Tell whether a call passes the keyword `shell=True`.
 * @param {{ open: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
function hasShellTrue({ open, source }) {
  const { code, partners } = source;

  return splitArguments({ code, open, partners }).some(({ from, to }) => code[from]?.value === 'shell' && code[from + 1]?.value === '=' && to === from + 3 && code[from + 2]?.value === 'True');
}

/**
 * The dynamic code and shell calls of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const defined = new Set(findDefinitions({ source }).map((definition) => source.code[definition.name]?.value ?? ''));
  const violations = [];

  for (const call of readCalls({ source })) {
    const offset = source.code[call.first]?.start ?? 0;
    const local = call.bare && defined.has(call.name);

    if (BUILTINS.has(call.name) && !local) {
      violations.push({ label: `\`${call.name}\` runs text as code; parse the data you expect instead`, offset });
    } else if (call.name === 'os.system') {
      violations.push({ label: '`os.system` runs a shell; call `subprocess.run` with an argument list', offset });
    } else if (call.name.startsWith('subprocess.') && hasShellTrue({ open: call.open, source })) {
      violations.push({ label: '`shell=True` runs the command in a shell; pass an argument list', offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
