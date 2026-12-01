/** Which files are executables, and which files are their helper modules. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { listSourceFiles, readSources } from './lib/index.mjs';

const RELATIVE = /^\.\.?\//u;
const TEST_FILE = /\.(?:test|spec)\.[^/]+$/u;
const ENTRY_POINT = /(?:^|\/)index\.[cm]?tsx?$/u;

/**
 * Tell whether a file is an executable: it starts with `#!`, or sits directly in a `scripts` or
 * `bin` folder and is neither a test file nor the folder's `index` entry point, which modules
 * import.
 * @param {{ file: string, text: string }} input
 * @returns {boolean}
 */
export function isExecutable({ file, text }) {
  const folder = file.split('/').at(-2) ?? '';
  const isModule = TEST_FILE.test(file) || ENTRY_POINT.test(file);

  return text.startsWith('#!') || ((folder === 'scripts' || folder === 'bin') && !isModule);
}

/**
 * Every executable under the scope.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly string[]>}
 */
export async function listExecutables({ scope }) {
  const executables = [];

  for (const file of await listSourceFiles({ scope })) {
    if (isExecutable({ file, text: await readFile(path.join(scope, file), 'utf-8') })) {
      executables.push(file);
    }
  }

  return executables;
}

/**
 * The executables under the scope and every source file they reach through relative imports.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly string[]>}
 */
export async function listScriptFiles({ scope }) {
  const known = new Set(await listSourceFiles({ scope }));
  const reached = [...(await listExecutables({ scope }))];

  for await (const source of readSources({ files: reached, scope })) {
    const file = source.path;

    for (const [index, token] of source.tokens.entries()) {
      const isSpecifier = token.kind === 'string' && ['from', 'import', '('].includes(source.tokens[index - 1]?.value ?? '');
      const target = path.posix.join(path.posix.dirname(file), token.value.slice(1, -1));

      if (isSpecifier && RELATIVE.test(token.value.slice(1, -1)) && known.has(target) && !reached.includes(target)) {
        reached.push(target);
      }
    }
  }

  return reached.toSorted();
}
