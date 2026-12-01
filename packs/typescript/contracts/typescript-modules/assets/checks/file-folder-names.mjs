/** Find each source file named after a folder beside it, such as `invoice-export.ts` beside `invoice-export/`. */
import { stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { listSourceFiles, printFindings } from './lib/index.mjs';

/**
 * Tell whether a folder exists under the scope.
 * @param {{ folder: string, scope: string }} input
 * @returns {Promise<boolean>}
 */
async function isFolder({ folder, scope }) {
  try {
    return (await stat(path.join(scope, folder))).isDirectory();
  } catch {
    return false;
  }
}

try {
  const scope = process.argv[2] ?? '.';
  const findings = [];

  for (const file of await listSourceFiles({ scope })) {
    const name = file.split('/').at(-1) ?? file;
    const stem = name.split('.')[0] ?? name;
    const sibling = path.posix.join(path.posix.dirname(file), stem);

    if (await isFolder({ folder: sibling, scope })) {
      findings.push({ column: 1, label: `\`${name}\` has the name of the folder \`${stem}/\` beside it; move it into the folder as \`index.ts\` or rename one`, line: 1, path: file });
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
