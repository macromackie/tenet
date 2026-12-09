/** Find each dependency listed in a `package.json` that no source file imports and no config or script names. */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { isUnreadable, listSourceFiles, locateOffset, noteSkipped, printFindings, readSource } from './lib/index.mjs';
import { findPackage, isBuiltinOrScheme, listPackages, readPackageName } from './package-graph.mjs';
import { readReferences } from './read-imports.mjs';

const SECTIONS = ['dependencies', 'devDependencies'];
const SKIP_DIRS = new Set(['.contracts', '.git', '.next', '.tenet', 'build', 'coverage', 'dist', 'node_modules', 'out']);
const SCRIPT_SOURCE = /\.(?:[cm]?js|jsx)$/u;
const CONFIG_TEXT = /^(?:\..*rc(?:\..+)?|.*\.config\.[cm]?[jt]s|tsconfig(?:\..+)?\.json|wrangler\.jsonc?|mise\.toml|.*\.css|.*\.ya?ml|.*\.toml)$/u;
const AMBIENT_TYPES = new Set(['bun', 'jest', 'mocha', 'node']);
const BIN_ALIASES = new Map([
  ['@ast-grep/cli', ['ast-grep', 'sg']],
  ['@biomejs/biome', ['biome']],
  ['@playwright/test', ['playwright']],
  ['@tailwindcss/postcss', ['tailwindcss']],
  ['tailwindcss', ['tailwind', 'tailwindcss']],
  ['typescript', ['tsc', 'tsserver']],
]);

/**
 * Walk every file under `folder` on disk for context (configs, CSS, JS scripts), skipping build and vendor folders.
 * @param {{ folder: string, scope: string }} input
 * @returns {Promise<readonly string[]>}
 */
async function walkContext({ folder, scope }) {
  const files = [];
  const queue = [folder];

  for (const current of queue) {
    const entries = await readdir(path.join(scope, current), { withFileTypes: true }).catch(() => []);

    for (const entry of entries) {
      const relative = current === '' ? entry.name : `${current}/${entry.name}`;

      if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) {
        queue.push(relative);
      } else if (entry.isFile()) {
        files.push(relative);
      }
    }
  }

  return files.toSorted();
}

/**
 * Tell whether `text` mentions `needle` as a token (not glued inside another identifier).
 * @param {{ needle: string, text: string }} input
 * @returns {boolean}
 */
function mentions({ needle, text }) {
  const escaped = needle.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&');

  return new RegExp(`(?<![\\w@/-])${escaped}(?![\\w-])`, 'u').test(text);
}

/**
 * The shorthand names a config file such as `.eslintrc` or `babel.config` may use for `name`.
 * @param {{ name: string }} input
 * @returns {readonly string[]}
 */
function listConfigNames({ name }) {
  const names = [name, ...(BIN_ALIASES.get(name) ?? [])];

  if (name.startsWith('eslint-plugin-')) {
    const short = name.slice('eslint-plugin-'.length);

    names.push(`plugin:${short}`, short);
  } else if (name.startsWith('eslint-config-')) {
    names.push(name.slice('eslint-config-'.length));
  } else if (name.startsWith('babel-plugin-')) {
    names.push(name.slice('babel-plugin-'.length));
  } else if (name.startsWith('@') && name.includes('/')) {
    const [scopeName, pkg] = name.split('/');

    names.push(pkg ?? '');
    if (pkg === 'eslint-plugin') {
      names.push(scopeName ?? '');
    }
  }

  return [...new Set(names.filter((entry) => entry !== ''))];
}

/**
 * Tell whether a `@types/*` dependency backs a declared, imported, or ambient package.
 * @param {{ allDeclared: ReadonlySet<string>, configText: string, imported: ReadonlySet<string>, name: string }} input
 * @returns {boolean}
 */
function isCoveredTypes({ allDeclared, configText, imported, name }) {
  if (!name.startsWith('@types/')) {
    return false;
  }

  const raw = name.slice('@types/'.length);
  const runtime = raw.includes('__') ? `@${raw.replace('__', '/')}` : raw;

  return AMBIENT_TYPES.has(raw) || allDeclared.has(runtime) || imported.has(runtime) || mentions({ needle: raw, text: configText });
}

/**
 * Locate the character offset of `"<dep>"` in a `package.json` text.
 * @param {{ name: string, text: string }} input
 * @returns {number}
 */
function findDependencyOffset({ name, text }) {
  const index = text.indexOf(`"${name}"`);

  return index === -1 ? 0 : index;
}

/**
 * Collect imported package names from a list of source files, skipping unreadable files with a note.
 * @param {{ files: readonly string[], packages: readonly import('./package-graph.mjs').Package[], scope: string }} input
 * @returns {Promise<ReadonlyMap<string, Set<string>>>}
 */
async function collectImports({ files, packages, scope }) {
  /** @type {Map<string, Set<string>>} */
  const byPackage = new Map(packages.map((entry) => [entry.dir, new Set()]));

  for (const file of files) {
    const owner = findPackage({ file, packages });

    if (owner === undefined) {
      continue;
    }

    try {
      const source = await readSource({ file, scope });
      const bucket = byPackage.get(owner.dir);

      for (const reference of readReferences({ source })) {
        if (!reference.specifier.startsWith('.') && !reference.specifier.startsWith('/') && !isBuiltinOrScheme({ specifier: reference.specifier })) {
          bucket?.add(readPackageName({ specifier: reference.specifier }));
        }
      }
    } catch (error) {
      if (isUnreadable(error)) {
        noteSkipped({ file, reason: error.message });
      } else {
        throw error;
      }
    }
  }

  return byPackage;
}

try {
  const scope = process.argv[2] ?? '.';
  const [tsFiles, packages] = await Promise.all([listSourceFiles({ scope }), listPackages({ scope })]);
  const allDisk = await walkContext({ folder: '', scope });
  const jsFiles = allDisk.filter((file) => SCRIPT_SOURCE.test(file));
  const importsByPackage = await collectImports({ files: [...new Set([...tsFiles, ...jsFiles])], packages, scope });
  const findings = [];

  for (const pkg of packages) {
    const manifestPath = pkg.dir === '' ? 'package.json' : `${pkg.dir}/package.json`;
    const manifestText = await readFile(path.join(scope, manifestPath), 'utf-8');
    const isWorkspaceRoot = pkg.json.workspaces !== undefined;
    const imported = new Set(importsByPackage.get(pkg.dir) ?? []);

    if (isWorkspaceRoot) {
      for (const bucket of importsByPackage.values()) {
        for (const name of bucket) {
          imported.add(name);
        }
      }
    }

    const ownConfigs = allDisk.filter((file) => {
      const base = path.posix.basename(file);
      const owned = isWorkspaceRoot || findPackage({ file, packages })?.dir === pkg.dir;

      return owned && (CONFIG_TEXT.test(base) || file.startsWith('mise-tasks/'));
    });

    const configChunks = await Promise.all(ownConfigs.map((file) => readFile(path.join(scope, file), 'utf-8').catch(() => '')));
    const configNames = ownConfigs.map((file) => path.posix.basename(file).replaceAll('.', ' '));
    const manifestContext = JSON.stringify({ ...pkg.json, dependencies: undefined, devDependencies: undefined, optionalDependencies: undefined, peerDependencies: undefined });
    const configText = [manifestContext, ...configNames, ...configChunks].join('\n');
    const allDeclared = new Set(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap((section) => Object.keys(/** @type {Record<string, unknown> | undefined} */ (pkg.json[section]) ?? {})));

    /** Companion packages implied by active scoped plugins such as `@tailwindcss/postcss` -> `tailwindcss`, `postcss`. */
    const companions = new Set();

    for (const declared of allDeclared) {
      if (declared.startsWith('@') && declared.includes('/') && !declared.startsWith('@types/') && (imported.has(declared) || mentions({ needle: declared, text: configText }))) {
        const [scopePart, pkgPart] = declared.slice(1).split('/');

        if (scopePart) {
          companions.add(scopePart);
        }

        if (pkgPart) {
          companions.add(pkgPart);
        }
      }
    }

    for (const section of SECTIONS) {
      const deps = Object.keys(/** @type {Record<string, unknown> | undefined} */ (pkg.json[section]) ?? {}).toSorted();

      for (const name of deps) {
        const usedByImport = imported.has(name);
        const usedByTypes = isCoveredTypes({ allDeclared, configText, imported, name });
        const usedByConfig = listConfigNames({ name }).some((candidate) => mentions({ needle: candidate, text: configText }));
        const usedByCompanion = companions.has(name);

        if (!usedByImport && !usedByTypes && !usedByConfig && !usedByCompanion) {
          const offset = findDependencyOffset({ name, text: manifestText });

          findings.push({ ...locateOffset({ offset, text: manifestText }), label: `\`${name}\` is listed in ${manifestPath} but never imported or named in config or scripts; remove it`, path: manifestPath });
        }
      }
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
