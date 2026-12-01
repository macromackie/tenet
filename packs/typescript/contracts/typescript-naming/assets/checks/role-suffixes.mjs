/** Find each source file whose name carries a catch-all role suffix such as `.utils`. */
import process from 'node:process';
import { listSourceFiles, printFindings } from './lib/index.mjs';

const CATCH_ALL = new Set(['common', 'helper', 'helpers', 'misc', 'util', 'utils']);

try {
  const findings = [];

  for (const file of await listSourceFiles({ scope: process.argv[2] ?? '.' })) {
    const name = file.split('/').at(-1) ?? file;
    const suffix = name.split('.').slice(1, -1).find((part) => CATCH_ALL.has(part));

    if (suffix !== undefined) {
      findings.push({ column: 1, label: `the file name \`${name}\` has the catch-all suffix \`.${suffix}\`; name the file for what it holds`, line: 1, path: file });
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
