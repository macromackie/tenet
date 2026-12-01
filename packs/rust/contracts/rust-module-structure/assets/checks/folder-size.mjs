/** Find each source folder with more than 20 files of one extension, and each folder nested deeper than 4 levels below `src`. */
import path from 'node:path';
import { listFiles, runScopeCheck } from './lib/index.mjs';

const MAX_FILES = 20;
const MAX_DEPTH = 4;

/**
 * The folders under a `src` folder that hold too many files of one extension or nest too deep.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Finding[]>}
 */
async function inspect({ scope }) {
  const files = await listFiles({ match: (file) => file.split('/').slice(0, -1).includes('src'), scope });
  const crowded = new Map();
  const deep = new Map();

  for (const file of files) {
    const parts = file.split('/');
    const folder = parts.slice(0, -1).join('/');
    const crowd = `${folder}\0${path.extname(file)}`;
    const nesting = parts.length - 1 - parts.indexOf('src') - 1;

    crowded.set(crowd, [...(crowded.get(crowd) ?? []), file]);

    if (nesting > MAX_DEPTH) {
      const tooDeep = parts.slice(0, parts.indexOf('src') + 1 + MAX_DEPTH + 1).join('/');

      deep.set(tooDeep, deep.get(tooDeep) ?? file);
    }
  }

  const findings = [];

  for (const [crowd, group] of crowded) {
    if (group.length > MAX_FILES) {
      const [folder, extension] = crowd.split('\0');

      findings.push({ column: 1, label: `\`${folder}\` holds ${group.length} \`${extension}\` files, more than ${MAX_FILES}; group related files into a subfolder`, line: 1, path: group[0] });
    }
  }

  for (const [folder, file] of deep) {
    findings.push({ column: 1, label: `\`${folder}\` nests more than ${MAX_DEPTH} levels below \`src\`; flatten the folders`, line: 1, path: file });
  }

  return findings;
}

await runScopeCheck({ inspect });
