/** Find each `pyproject.toml` with dependencies and no lockfile beside it or in a parent folder. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { listSourceFiles, runScopeCheck, skipUnreadable, walkFiles } from './lib/index.mjs';
import { readToml } from './read-toml.mjs';

const LOCKFILES = new Set(['Pipfile.lock', 'poetry.lock', 'uv.lock']);

/**
 * Tell whether a pyproject declares any dependency: a non-empty list under `project`, a
 * dependency group, a uv development list, or a Poetry dependency other than `python`.
 * @param {{ toml: import('./read-toml.mjs').Toml }} input
 * @returns {boolean}
 */
function hasDependencies({ toml }) {
  return toml.entries.some(({ node, path: keys }) => {
    const [first, second, third, fourth] = keys;
    const listed = node.type === 'array' && node.items.length > 0;
    const project = first === 'project' && (second === 'dependencies' || second === 'optional-dependencies') && listed;
    const group = first === 'dependency-groups' && listed;
    const uv = first === 'tool' && second === 'uv' && third === 'dev-dependencies' && listed;
    const poetry = first === 'tool' && second === 'poetry' && ((third === 'dependencies' && keys.length === 4 && fourth !== 'python') || (third === 'group' && keys[4] === 'dependencies' && keys.length === 6));

    return project || group || uv || poetry;
  });
}

await runScopeCheck({
  inspect: async ({ scope }) => {
    const locks = await walkFiles({ match: (file) => LOCKFILES.has(path.posix.basename(file)), scope });
    const lockFolders = new Set(locks.map((file) => path.posix.dirname(file)));
    const findings = [];

    for (const file of await listSourceFiles({ pattern: /^pyproject\.toml$/u, scope })) {
      const toml = await skipUnreadable({ file, read: async () => readToml({ text: await readFile(path.join(scope, file), 'utf-8') }) });

      if (toml === undefined) {
        continue;
      }

      const folders = [];

      for (let folder = path.posix.dirname(file); ; folder = path.posix.dirname(folder)) {
        folders.push(folder);

        if (folder === '.') {
          break;
        }
      }

      if (hasDependencies({ toml }) && !folders.some((folder) => lockFolders.has(folder))) {
        findings.push({ column: 1, label: 'this project declares dependencies but no `uv.lock`, `poetry.lock` or `Pipfile.lock` is committed beside it or above it', line: 1, path: file });
      }
    }

    return findings;
  },
});
