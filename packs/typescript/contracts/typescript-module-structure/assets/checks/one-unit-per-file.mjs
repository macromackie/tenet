/** Find each source file that declares more than one class or exports more than one function, except `index` files. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { runCheck } from './lib/index.mjs';

const INDEX_FILE = /^index\.[cm]?[jt]sx?$/u;
const INDEX_NAMES = ['index.ts', 'index.tsx', 'index.mts', 'index.cts'];

/** A module's errors file holds its tagged error classes, and its schemas file its schema classes. */
const CLASS_GROUP_FILE = /^(?:errors|schemas)\.[cm]?tsx?$/u;

/** Names that a route framework requires a module to export, such as `loader` or `generateMetadata`. */
const FRAMEWORK_EXPORTS = new Set([
  'DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT', 'action', 'clientAction', 'clientLoader', 'clientMiddleware', 'dynamic',
  'dynamicParams', 'fetchCache', 'generateMetadata', 'generateStaticParams', 'generateViewport', 'headers', 'links', 'loader',
  'maxDuration', 'meta', 'metadata', 'middleware', 'preferredRegion', 'revalidate', 'runtime', 'shouldRevalidate', 'viewport',
]);

/**
 * Tell whether the entry point beside a file re-exports it under one namespace, such as
 * `export * as SitePaths from './site-paths.ts'`. Such a file is a namespace file.
 * @param {{ file: string, scope: string }} input
 * @returns {Promise<boolean>}
 */
async function isNamespaceFile({ file, scope }) {
  const folder = path.posix.dirname(file);
  const base = path.posix.basename(file);
  const stem = base.replace(/\.[cm]?[jt]sx?$/u, '');
  const pattern = new RegExp(`export\\s*\\*\\s*as\\s+[$\\w]+\\s+from\\s*['"]\\./(?:${base.replaceAll('.', String.raw`\.`)}|${stem})['"]`, 'u');

  for (const name of INDEX_NAMES) {
    const text = await readFile(path.join(scope, folder, name), 'utf-8').catch(() => '');

    if (pattern.test(text)) {
      return true;
    }
  }

  return false;
}

/**
 * The names of the functions that a source declares, and the function-valued constants too, with
 * the token that declares each.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {Map<string, { exported: boolean, offset: number }>}
 */
function listFunctions({ source }) {
  const { code, partners } = source;
  const functions = new Map();

  for (const [index, token] of code.entries()) {
    const member = code[index - 1]?.value === '.';
    const exported = code[index - 1]?.value === 'export' || (code[index - 1]?.value === 'async' && code[index - 2]?.value === 'export');
    const defaulted = code[index - 1]?.value === 'default';

    if (token.value === 'function' && !member && code[index + 1]?.kind === 'identifier') {
      functions.set(code[index + 1].value, { exported: exported || defaulted || code[index - 2]?.value === 'export', offset: token.start });
    }

    if (['const', 'let', 'var'].includes(token.value) && !member && code[index + 1]?.kind === 'identifier' && code[index + 2]?.value === '=') {
      let at = index + 3;

      at += code[at]?.value === 'async' ? 1 : 0;

      const close = code[at]?.value === '(' ? partners.get(at) : undefined;
      const arrow = close !== undefined ? code[close + 1]?.value === '=>' : code[at]?.kind === 'identifier' && code[at + 1]?.value === '=>';

      if (arrow || code[at]?.value === 'function') {
        functions.set(code[index + 1].value, { exported, offset: token.start });
      }
    }
  }

  return functions;
}

/**
 * The names that an `export { ... }` list without `from` exports.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {Set<string>}
 */
function listListedExports({ source }) {
  const { code, partners } = source;
  const names = new Set();

  for (const [index, token] of code.entries()) {
    const close = partners.get(index + 1);

    if (token.value === 'export' && code[index + 1]?.value === '{' && close !== undefined && code[close + 1]?.value !== 'from') {
      for (let at = index + 2; at < close; at += 1) {
        if (code[at]?.kind === 'identifier' && code[at + 1]?.value !== 'as' && code[at - 1]?.value !== 'as') {
          names.add(code[at].value);
        } else if (code[at]?.kind === 'identifier' && code[at + 1]?.value === 'as') {
          names.add(code[at].value);
        }
      }
    }
  }

  return names;
}

/**
 * The classes beyond the first and the exported functions beyond the first in one source.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  const base = source.path.split('/').at(-1) ?? '';

  if (INDEX_FILE.test(base) || (await isNamespaceFile({ file: source.path, scope }))) {
    return [];
  }

  const { code } = source;
  const declared = code.filter((token, index) => token.value === 'class' && code[index - 1]?.value !== '.' && code[index + 1]?.kind === 'identifier' && !['extends', 'implements'].includes(code[index + 1]?.value ?? ''));
  const classes = CLASS_GROUP_FILE.test(base) ? [] : declared;
  const listed = listListedExports({ source });
  const functions = [...listFunctions({ source })].filter(([name]) => !FRAMEWORK_EXPORTS.has(name));
  const exported = functions.filter(([name, entry]) => entry.exported || listed.has(name)).map(([name, entry]) => ({ name, offset: entry.offset }));

  return [
    ...classes.slice(1).map((token) => ({ label: 'this file already declares a class; give each class its own file', offset: token.start })),
    ...exported.slice(1).map((entry) => ({ label: `this file already exports a function; move \`${entry.name}\` to its own file`, offset: entry.offset })),
  ];
}

await runCheck({ inspect });
