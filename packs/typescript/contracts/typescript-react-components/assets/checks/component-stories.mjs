/** Find each exported component of a project that uses Storybook that has no sibling story file. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { findFunctions, listFiles, locateOffset, printFindings, readFunctionName, readSource } from './lib/index.mjs';

const STORYBOOK = /^(?:storybook|@storybook\/.+)$/u;
const COMPONENT = /^[A-Z][A-Za-z0-9]*$/u;
const NOT_COMPONENT_FILE = /\.(?:stories|test|spec)\.tsx$/u;
const WRAPPERS = new Set(['forwardRef', 'memo']);
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

/**
 * The folders whose `package.json` lists Storybook, relative to the scope.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly string[]>}
 */
async function listStorybookFolders({ scope }) {
  const folders = [];

  for (const file of await listFiles({ match: /^package\.json$/u, scope })) {
    const manifest = JSON.parse(await readFile(path.join(scope, file), 'utf-8'));
    const names = DEPENDENCY_FIELDS.flatMap((field) => Object.keys(manifest[field] ?? {}));

    if (names.some((name) => STORYBOOK.test(name))) {
      folders.push(path.posix.dirname(file));
    }
  }

  return folders;
}

/**
 * Tell whether the name at `at` is declared by an `export` statement, such as
 * `export async function Name` or `export const Name`.
 * @param {{ at: number, code: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function isExported({ at, code }) {
  let before = at - 1;

  while (['*', 'async', 'const', 'function'].includes(code[before]?.value ?? '')) {
    before -= 1;
  }

  return code[before]?.value === 'export';
}

/**
 * The exported components of one source: a function, or a `memo` or `forwardRef` call, bound to
 * a name with a capital, that holds markup.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/tokenize-source.mjs').Token[]}
 */
function listComponents({ source }) {
  const { code, partners } = source;
  const names = [];

  for (const found of findFunctions({ source })) {
    const name = readFunctionName({ code, found })?.token;

    if (name !== undefined && code.slice(found.body, found.end).some((token) => token.kind === 'jsx')) {
      names.push(name);
    }
  }

  for (const [index, token] of code.entries()) {
    const close = partners.get(index + 1) ?? index;

    if (WRAPPERS.has(token.value) && code[index + 1]?.value === '(' && code[index - 1]?.value === '=' && code.slice(index, close).some((entry) => entry.kind === 'jsx')) {
      names.push(code[index - 2]);
    }
  }

  return names.filter((name) => name !== undefined && COMPONENT.test(name.value) && isExported({ at: code.indexOf(name), code }));
}

/**
 * Find the components that lack a story, and print them.
 * @returns {Promise<void>}
 */
async function main() {
  const scope = process.argv[2] ?? '.';
  const folders = await listStorybookFolders({ scope });
  const files = await listFiles({ match: /\.tsx$/u, scope });
  const known = new Set(files);
  const findings = [];

  for (const file of files.filter((entry) => !NOT_COMPONENT_FILE.test(entry))) {
    const inProject = folders.some((folder) => folder === '.' || file.startsWith(`${folder}/`));
    const story = file.replace(/\.tsx$/u, '.stories.tsx');

    if (!inProject || known.has(story)) {
      continue;
    }

    const source = await readSource({ file, scope });

    for (const token of listComponents({ source })) {
      findings.push({ ...locateOffset({ offset: token.start, text: source.text }), label: `\`${token.value}\` is exported without a story; add \`${path.posix.basename(story)}\` beside it`, path: file });
    }
  }

  printFindings({ findings });
}

try {
  await main();
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
