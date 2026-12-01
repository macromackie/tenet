/** Find each source folder with more than 20 files of one extension, or nested more than 4 levels below its source root. */
import { access } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { listSourceFiles, printFindings } from './lib/index.mjs';

const MAX_FILES = 20;
const MAX_DEPTH = 4;

const SOURCE_ROOTS = new Set(['src', 'test', 'tests']);

/**
 * The folders of a file's path that hold a `package.json`, read once each.
 * @param {{ folders: readonly string[], packages: Map<string, boolean>, scope: string }} input
 * @returns {Promise<readonly boolean[]>}
 */
async function readPackageFolders({ folders, packages, scope }) {
  const found = [];

  for (const [index] of folders.entries()) {
    const folder = folders.slice(0, index + 1).join('/');

    if (!packages.has(folder)) {
      packages.set(folder, await access(path.join(scope, folder, 'package.json')).then(() => true, () => false));
    }

    found.push(packages.get(folder) ?? false);
  }

  return found;
}

/**
 * The folders of a file below its source root. The root is the package's `src`, `test` or `tests` folder when the file
 * is in one, else the nearest folder that holds a `package.json`. Without a package, it is the first `src` folder on the
 * path, else the scope.
 * @param {{ file: string, packages: Map<string, boolean>, scope: string }} input
 * @returns {Promise<readonly string[]>}
 */
async function readFolderBelowRoot({ file, packages, scope }) {
  const parts = path.posix.dirname(file).split('/').filter((part) => part !== '.');
  const isPackage = await readPackageFolders({ folders: parts, packages, scope });
  const nearest = isPackage.lastIndexOf(true);

  const isScopePackage = await access(path.join(scope, 'package.json')).then(() => true, () => false);

  if (nearest === -1 && !isScopePackage) {
    return parts.slice(parts.indexOf('src') + 1);
  }

  const root = SOURCE_ROOTS.has(parts[nearest + 1] ?? '') ? nearest + 2 : nearest + 1;

  return parts.slice(root);
}

try {
  const scope = process.argv[2] ?? '.';
  const groups = new Map();
  const findings = [];
  const deep = new Set();
  const packages = new Map();

  for (const file of await listSourceFiles({ scope })) {
    const key = `${path.posix.dirname(file)}\0${path.posix.extname(file)}`;
    const below = await readFolderBelowRoot({ file, packages, scope });
    const folder = path.posix.dirname(file);

    groups.set(key, [...(groups.get(key) ?? []), file]);

    if (below.length > MAX_DEPTH && !deep.has(folder)) {
      deep.add(folder);
      findings.push({ column: 1, label: `this folder is ${below.length} levels below the source root; keep the tree at most ${MAX_DEPTH} deep`, line: 1, path: file });
    }
  }

  for (const files of groups.values()) {
    if (files.length > MAX_FILES) {
      findings.push({ column: 1, label: `this folder holds ${files.length} \`${path.posix.extname(files[0])}\` files, more than ${MAX_FILES}; group them by role into subfolders`, line: 1, path: files[0] });
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
