/** The packages under a scope, which package owns a file, and how a specifier names a package or a file. */
import { builtinModules } from 'node:module';
import path from 'node:path';
import { listFiles, noteSkipped } from './lib/index.mjs';
import { readJson } from './read-json.mjs';

const TS_EXTENSION = /\.(?:ts|tsx|mts|cts)$/u;
const JS_TO_TS = new Map([['.js', ['.ts', '.tsx']], ['.jsx', ['.tsx']], ['.mjs', ['.mts']], ['.cjs', ['.cts']]]);
const INDEXES = ['index.ts', 'index.tsx', 'index.mts', 'index.cts'];

/**
 * One package: its folder relative to the scope (empty for the scope itself) and its manifest.
 * @typedef {{ readonly dir: string, readonly json: Record<string, unknown> }} Package
 */

/**
 * One tsconfig's way to name files: the folder it sits in, its `baseUrl` folder if any, and its `paths`.
 * @typedef {{ readonly base: string, readonly dir: string, readonly paths: Readonly<Record<string, readonly string[]>> }} Aliases
 */

/**
 * Every `package.json` under the scope, sorted by folder.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly Package[]>}
 */
export async function listPackages({ scope }) {
  const files = await listFiles({ match: /^package\.json$/u, scope });
  const packages = [];

  for (const file of files) {
    try {
      const json = await readJson({ file, scope });

      packages.push({ dir: path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file), json });
    } catch (error) {
      noteSkipped({ file, reason: error instanceof Error ? error.message : String(error) });
    }
  }

  return packages;
}

/**
 * Every `tsconfig*.json` under the scope, as the aliases it declares.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly Aliases[]>}
 */
export async function listAliases({ scope }) {
  const files = await listFiles({ match: /^tsconfig(?:\..+)?\.json$/u, scope });
  const aliases = [];

  for (const file of files) {
    try {
      const options = /** @type {{ baseUrl?: string, paths?: Record<string, string[]> }} */ (/** @type {{ compilerOptions?: object }} */ (await readJson({ file, scope })).compilerOptions ?? {});
      const dir = path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file);

      aliases.push({ base: path.posix.join(dir, options.baseUrl ?? '.'), dir, paths: options.paths ?? {} });
    } catch (error) {
      noteSkipped({ file, reason: error instanceof Error ? error.message : String(error) });
    }
  }

  return aliases;
}

/**
 * The package that owns a file: the one in the nearest folder above it.
 * @param {{ file: string, packages: readonly Package[] }} input
 * @returns {Package | undefined}
 */
export function findPackage({ file, packages }) {
  return packages.filter((entry) => entry.dir === '' || file.startsWith(`${entry.dir}/`)).toSorted((left, right) => right.dir.length - left.dir.length)[0];
}

/**
 * Tell whether a specifier names a module built into Node, or uses a scheme such as `node:` or `npm:`.
 * @param {{ specifier: string }} input
 * @returns {boolean}
 */
export function isBuiltinOrScheme({ specifier }) {
  return specifier.includes(':') || builtinModules.includes(specifier.split('/')[0] ?? '');
}

/**
 * The package a bare specifier names: `@scope/name` or `name`.
 * @param {{ specifier: string }} input
 * @returns {string}
 */
export function readPackageName({ specifier }) {
  const parts = specifier.split('/');

  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? '');
}

/**
 * The source files a path may mean: the path itself, a `.ts` file for a `.js` name, a name
 * without extension, or a folder with an `index`.
 * @param {{ target: string }} input
 * @returns {readonly string[]}
 */
function listCandidates({ target }) {
  const extension = path.posix.extname(target);

  return [target, ...(JS_TO_TS.get(extension) ?? []).map((other) => target.slice(0, -extension.length) + other), ...['.ts', '.tsx', '.mts', '.cts'].map((other) => target + other), ...INDEXES.map((name) => `${target}/${name}`)];
}

/**
 * The source file a specifier names, or undefined. A relative specifier is read from the importing
 * file, and any other from the `baseUrl` and `paths` of each tsconfig above the importer.
 * @param {{ aliases: readonly Aliases[], files: ReadonlySet<string>, from: string, specifier: string }} input
 * @returns {string | undefined}
 */
export function resolveSpecifier({ aliases, files, from, specifier }) {
  const folder = path.posix.dirname(from);
  const targets = [];

  if (specifier.startsWith('.')) {
    targets.push(path.posix.join(folder, specifier));
  }

  if (specifier.startsWith('@/') || specifier.startsWith('~/')) {
    const ancestors = folder.split('/').map((_, depth, parts) => parts.slice(0, depth + 1).join('/'));

    targets.push(...['', ...ancestors].map((ancestor) => path.posix.join(ancestor, 'src', specifier.slice(2))));
  }

  for (const entry of aliases.filter((alias) => alias.dir === '' || from.startsWith(`${alias.dir}/`))) {
    for (const [pattern, replacements] of Object.entries(entry.paths)) {
      const star = pattern.indexOf('*');
      const hit = star === -1 ? specifier === pattern : specifier.startsWith(pattern.slice(0, star)) && specifier.endsWith(pattern.slice(star + 1));
      const middle = star === -1 ? '' : specifier.slice(star, specifier.length - (pattern.length - star - 1));

      for (const replacement of hit ? replacements : []) {
        targets.push(path.posix.join(entry.dir, replacement.replace('*', middle)));
      }
    }

    targets.push(path.posix.join(entry.base, specifier));
  }

  return targets.flatMap((target) => listCandidates({ target })).find((candidate) => files.has(candidate) && TS_EXTENSION.test(candidate));
}

/**
 * Tell whether a specifier is an alias a tsconfig above `from` declares in `paths`, or one of the
 * conventional aliases `@/x`, `~/x` and `#x`, so it names no package.
 * @param {{ aliases: readonly Aliases[], from: string, specifier: string }} input
 * @returns {boolean}
 */
export function isAlias({ aliases, from, specifier }) {
  const patterns = aliases.filter((alias) => alias.dir === '' || from.startsWith(`${alias.dir}/`)).flatMap((alias) => Object.keys(alias.paths));
  const declared = patterns.some((pattern) => (pattern.includes('*') ? specifier.startsWith(pattern.slice(0, pattern.indexOf('*'))) : specifier === pattern));

  return declared || ['@/', '~/', '#'].some((prefix) => specifier.startsWith(prefix));
}
