/** Find each source folder with more than 20 files of one extension or nested more than 4 levels deep. */
import path from 'node:path';
import { listSourceFiles, runScopeCheck, walkFiles } from './lib/index.mjs';

const MAX_FILES = 20;
const MAX_DEPTH = 4;
const PROJECT_FILES = new Set(['pyproject.toml', 'setup.cfg', 'setup.py']);

/**
 * The source root of a folder: the nearest folder at or above it that is named `src`, holds a project file such as
 * `pyproject.toml`, or holds a package without being one, as the folder Python imports top-level packages from.
 * Without one, the root is the scope.
 * @param {{ folder: string, packages: ReadonlySet<string>, projects: ReadonlySet<string> }} input
 * @returns {string}
 */
function findSourceRoot({ folder, packages, projects }) {
  const parts = folder === '.' ? [] : folder.split('/');

  for (let length = parts.length; length > 0; length -= 1) {
    const candidate = parts.slice(0, length).join('/');
    const holdsPackage = [...packages].some((found) => path.posix.dirname(found) === candidate);

    if (parts[length - 1] === 'src' || projects.has(candidate) || (holdsPackage && !packages.has(candidate))) {
      return candidate;
    }
  }

  return '.';
}

await runScopeCheck({
  inspect: async ({ scope }) => {
    const context = await walkFiles({ match: (file) => ['__init__.py', ...PROJECT_FILES].includes(path.posix.basename(file)), scope });
    const packages = new Set(context.filter((file) => file.endsWith('__init__.py')).map((file) => path.posix.dirname(file)));
    const projects = new Set(context.filter((file) => PROJECT_FILES.has(path.posix.basename(file))).map((file) => path.posix.dirname(file)));
    const files = await listSourceFiles({ pattern: /./u, scope });
    const folders = new Map();

    for (const file of files) {
      const folder = path.posix.dirname(file);
      const entry = folders.get(folder) ?? { extensions: new Map(), first: file, python: false };

      entry.python ||= file.endsWith('.py');
      entry.extensions.set(path.posix.extname(file), [...(entry.extensions.get(path.posix.extname(file)) ?? []), file]);
      folders.set(folder, entry);
    }

    const findings = [];

    for (const [folder, entry] of folders) {
      const root = findSourceRoot({ folder, packages, projects });
      const depth = folder === root ? 0 : path.posix.relative(root, folder).split('/').length;

      if (entry.python && depth > MAX_DEPTH) {
        findings.push({ column: 1, label: `this folder is ${depth} levels below the source root \`${root}\`; keep the tree at most ${MAX_DEPTH} deep`, line: 1, path: entry.first });
      }

      for (const [extension, group] of entry.extensions) {
        if (entry.python && group.length > MAX_FILES) {
          findings.push({ column: 1, label: `this folder holds ${group.length} \`${extension}\` files, more than ${MAX_FILES}; group them by role into subfolders`, line: 1, path: group[0] ?? entry.first });
        }
      }
    }

    return findings;
  },
});
