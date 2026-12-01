/** Find each relative import that does not name an existing file by its own name and extension. */
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { CONFIG_FILE, listSpecifiers, resolveRelative } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

const EXTENSIONS = ['.ts', '.mts', '.cts', '.tsx', '/index.ts'];

/**
 * Tell whether `file` under the scope is a regular file.
 * @param {{ file: string, scope: string }} input
 * @returns {Promise<boolean>}
 */
async function isFile({ file, scope }) {
  try {
    return (await stat(path.join(scope, file))).isFile();
  } catch {
    return false;
  }
}

/**
 * The relative imports of one source that name no file.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  const violations = [];

  for (const { offset, specifier } of listSpecifiers({ source })) {
    const target = resolveRelative({ file: source.path, specifier });

    if (target === undefined || (await isFile({ file: target, scope }))) {
      continue;
    }

    const stem = target.replace(/\.[cm]?js$/u, '');
    let hint = '';

    for (const extension of EXTENSIONS) {
      const candidate = `${stem}${extension}`;

      if (hint === '' && (await isFile({ file: candidate, scope }))) {
        const relative = path.posix.relative(path.posix.dirname(source.path), candidate);
        hint = `; name the file itself, such as '${relative.startsWith('.') ? relative : `./${relative}`}'`;
      }
    }

    violations.push({ label: `the import '${specifier}' names no file${hint}`, offset });
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) });
