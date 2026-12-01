/** Find each `package.json` with dependencies that has no lockfile beside it or in a parent folder inside the scope. */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { isUnreadable, listFiles, noteSkipped, printFindings } from './lib/index.mjs';

const LOCKFILES = new Set(['bun.lock', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']);
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies'];

/**
 * Whether the folder at `folder`, relative to the scope, or one of its parents up to the scope holds a lockfile.
 * @param {{ folder: string, scope: string }} input
 * @returns {Promise<boolean>}
 */
async function hasLockfile({ folder, scope }) {
  const names = await readdir(path.join(scope, folder));

  if (names.some((name) => LOCKFILES.has(name))) {
    return true;
  }

  return folder === '.' ? false : hasLockfile({ folder: path.dirname(folder), scope });
}

try {
  const scope = process.argv[2] ?? '.';
  const findings = [];

  for (const file of await listFiles({ match: /^package\.json$/u, scope })) {
    const manifest = await readFile(path.join(scope, file), 'utf-8')
      .then((text) => JSON.parse(text))
      .catch((error) => {
        if (!(error instanceof SyntaxError || isUnreadable(error))) {
          throw error;
        }

        noteSkipped({ file, reason: error.message });
      });

    if (manifest === undefined) {
      continue;
    }

    const hasDependencies = DEPENDENCY_FIELDS.some((field) => Object.keys(manifest[field] ?? {}).length > 0);

    if (hasDependencies && !(await hasLockfile({ folder: path.dirname(file), scope }))) {
      findings.push({ column: 1, label: 'this manifest has dependencies but no lockfile beside it or above it', line: 1, path: file });
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
