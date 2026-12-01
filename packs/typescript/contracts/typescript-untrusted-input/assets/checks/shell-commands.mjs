/** Find each `exec` or `execSync` of `child_process`, and each `shell` option other than `false`. */
import { runCheck } from './lib/index.mjs';

const MODULES = new Set(['child_process', 'node:child_process']);
const SHELL_CALLS = new Set(['exec', 'execSync']);

/**
 * Tell whether a token is a string naming the `child_process` module.
 * @param {import('./lib/tokenize-source.mjs').Token | undefined} token
 * @returns {boolean}
 */
function isModule(token) {
  return token?.kind === 'string' && MODULES.has(token.value.slice(1, -1));
}

/**
 * Read the local names bound by one binding list, such as `{ exec, spawn as run }`, `cp` or
 * `cp, { exec }`: the local names of the shell calls, and the local names of the whole module.
 * @param {{ slice: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {{ modules: string[], shells: string[] }}
 */
function readBindings({ slice }) {
  const modules = [];
  const shells = [];
  const open = slice.findIndex((token) => token.value === '{');
  const whole = (open === -1 ? slice : slice.slice(0, open)).filter((token) => token.kind === 'identifier' && token.value !== 'as');
  let entry = [];

  if (whole.length > 0) {
    modules.push(whole.at(-1).value);
  }

  for (const token of open === -1 ? [] : [...slice.slice(open + 1), { value: ',' }]) {
    if (token.value === ',' || token.value === '}') {
      const [imported, ...rest] = entry;

      if (imported !== undefined && SHELL_CALLS.has(imported.value)) {
        shells.push((rest.at(-1) ?? imported).value);
      }

      entry = [];
    } else if (token.value !== 'as' && token.value !== ':' && token.value !== 'type') {
      entry.push(token);
    }
  }

  return { modules, shells };
}

/**
 * The names a source binds to the shell calls of `child_process` and to the module itself, and
 * the indexes of the binding tokens, which are not uses.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number> }} input
 * @returns {{ declared: Set<number>, modules: Set<string>, shells: Set<string> }}
 */
function readImports({ code, partners }) {
  const found = { declared: new Set(), modules: new Set(), shells: new Set() };

  for (const [index, token] of code.entries()) {
    if (!isModule(token)) {
      continue;
    }

    let range;

    if (code[index - 1]?.value === 'from') {
      range = [code.findLastIndex((entry, at) => at < index && entry.value === 'import') + 1, index - 1];
    } else if (code[index - 1]?.value === '(' && ['import', 'require'].includes(code[index - 2]?.value ?? '')) {
      const call = code[index - 3]?.value === 'await' ? index - 3 : index - 2;
      const pattern = call - 2;

      if (code[call - 1]?.value === '=') {
        range = [code[pattern]?.value === '}' ? (partners.get(pattern) ?? pattern) : pattern, call - 1];
      }
    }

    if (range !== undefined) {
      const { modules, shells } = readBindings({ slice: code.slice(...range) });

      for (let at = range[0]; at < range[1]; at += 1) {
        found.declared.add(at);
      }

      modules.forEach((name) => found.modules.add(name));
      shells.forEach((name) => found.shells.add(name));
    }
  }

  return found;
}

/**
 * The shell use in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;

  if (!code.some(isModule)) {
    return [];
  }

  const { declared, modules, shells } = readImports({ code, partners });
  const violations = [];

  for (const [index, token] of code.entries()) {
    const previous = code[index - 1];
    const next = code[index + 1];

    if (token.kind !== 'identifier' || declared.has(index)) {
      continue;
    }

    const bound = previous?.value !== '.' && shells.has(token.value) && next?.value !== ':';
    const member =
      previous?.value === '.' &&
      SHELL_CALLS.has(token.value) &&
      (modules.has(code[index - 2]?.value ?? '') || (code[index - 2]?.value === ')' && isModule(code[(partners.get(index - 2) ?? 0) + 1])));

    if (bound || member) {
      violations.push({ label: `\`${token.value}\` runs its command through a shell; use \`execFile\` or \`spawn\` with an argument list`, offset: token.start });
    }

    if (token.value === 'shell' && next?.value === ':' && ['string', 'template'].includes(code[index + 2]?.kind ?? '')) {
      violations.push({ label: 'the `shell` option starts a shell; pass the arguments as a list', offset: token.start });
    }

    if (token.value === 'shell' && next?.value === ':' && code[index + 2]?.value === 'true') {
      violations.push({ label: 'the `shell` option starts a shell; pass the arguments as a list', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
