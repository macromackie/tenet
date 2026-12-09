/** Find each workspace package imported without a matching entry in its `package.json` `exports` map. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { isUnreadable, listSourceFiles, locateOffset, noteSkipped, printFindings, readSource } from './lib/index.mjs';
import { findPackage, isBuiltinOrScheme, listPackages, readPackageName } from './package-graph.mjs';
import { readReferences } from './read-imports.mjs';

/**
 * Tell whether `exportsField` in a `package.json` allows importing `subpath` (`.` or `./foo`).
 * @param {{ exportsField: unknown, subpath: string }} input
 * @returns {boolean}
 */
function matchesExports({ exportsField, subpath }) {
  if (typeof exportsField === 'string' || Array.isArray(exportsField)) {
    return subpath === '.';
  }

  if (typeof exportsField !== 'object' || exportsField === null) {
    return false;
  }

  const entries = Object.entries(exportsField);
  const hasSubpathKeys = entries.some(([key]) => key.startsWith('.'));

  if (!hasSubpathKeys) {
    return subpath === '.';
  }

  for (const [pattern, target] of entries) {
    if (target === null) {
      continue;
    }

    if (pattern === subpath) {
      return true;
    }

    const star = pattern.indexOf('*');

    if (star !== -1) {
      const prefix = pattern.slice(0, star);
      const suffix = pattern.slice(star + 1);

      if (subpath.startsWith(prefix) && subpath.endsWith(suffix) && subpath.length >= prefix.length + suffix.length) {
        return true;
      }
    }
  }

  return false;
}

try {
  const scope = process.argv[2] ?? '.';
  const [files, packages] = await Promise.all([listSourceFiles({ scope }), listPackages({ scope })]);
  /** @type {Map<string, import('./package-graph.mjs').Package>} */
  const byName = new Map();

  for (const pkg of packages) {
    if (typeof pkg.json.name === 'string' && pkg.json.name !== '') {
      byName.set(pkg.json.name, pkg);
    }
  }

  const findings = [];
  const reportedMissingMap = new Set();

  for (const file of files) {
    const owner = findPackage({ file, packages });
    let source;

    try {
      source = await readSource({ file, scope });
    } catch (error) {
      if (isUnreadable(error)) {
        noteSkipped({ file, reason: error.message });
        continue;
      }

      throw error;
    }

    for (const reference of readReferences({ source })) {
      const { specifier } = reference;

      if (specifier.startsWith('.') || specifier.startsWith('/') || isBuiltinOrScheme({ specifier })) {
        continue;
      }

      const name = readPackageName({ specifier });
      const target = byName.get(name);

      if (target === undefined || target.dir === owner?.dir) {
        continue;
      }

      const manifestPath = target.dir === '' ? 'package.json' : `${target.dir}/package.json`;
      const subpath = specifier === name ? '.' : `./${specifier.slice(name.length + 1)}`;

      if (target.json.exports === undefined || target.json.exports === null) {
        if (!reportedMissingMap.has(manifestPath)) {
          reportedMissingMap.add(manifestPath);
          const manifestText = await readFile(path.join(scope, manifestPath), 'utf-8');
          const offset = Math.max(0, manifestText.indexOf('"name"'));

          findings.push({ ...locateOffset({ offset, text: manifestText }), label: `\`${name}\` is imported without an \`exports\` map in ${manifestPath}; list its supported entry points in \`exports\``, path: manifestPath });
        }
      } else if (!matchesExports({ exportsField: target.json.exports, subpath })) {
        findings.push({ ...locateOffset({ offset: reference.offset, text: source.text }), label: `\`${specifier}\` is not listed in the \`exports\` map of ${manifestPath}; add \`${subpath}\` to \`exports\` or import a listed entry point`, path: file });
      }
    }
  }

  for (const pkg of packages) {
    const manifestPath = pkg.dir === '' ? 'package.json' : `${pkg.dir}/package.json`;
    const isPublishable = pkg.json.private !== true && typeof pkg.json.name === 'string' && (pkg.json.main !== undefined || pkg.json.module !== undefined);

    if (isPublishable && (pkg.json.exports === undefined || pkg.json.exports === null) && !reportedMissingMap.has(manifestPath)) {
      const manifestText = await readFile(path.join(scope, manifestPath), 'utf-8');
      const offset = Math.max(0, manifestText.indexOf('"main"') !== -1 ? manifestText.indexOf('"main"') : manifestText.indexOf('"module"'));

      findings.push({ ...locateOffset({ offset, text: manifestText }), label: `\`${pkg.json.name}\` declares \`main\` or \`module\` without an \`exports\` map; list its supported entry points in \`exports\``, path: manifestPath });
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
