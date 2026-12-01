/** Find each TypeScript source file whose name is not kebab-case. */
import process from 'node:process';
import { listSourceFiles, printFindings } from './lib/index.mjs';

const KEBAB_PART = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

try {
  const findings = [];

  for (const file of await listSourceFiles({ scope: process.argv[2] ?? '.' })) {
    const name = file.split('/').at(-1) ?? file;
    const parts = name.split('.').slice(0, -1);

    if (!parts.every((part) => KEBAB_PART.test(part))) {
      findings.push({ column: 1, label: `the file name \`${name}\` is not kebab-case, such as \`invoice-total.ts\``, line: 1, path: file });
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
