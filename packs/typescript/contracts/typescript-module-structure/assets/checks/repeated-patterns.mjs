/** Find each regular expression literal of 20 or more characters that appears in more than one non-test file. */
import process from 'node:process';
import { listSourceFiles, locateOffset, printFindings, readSource } from './lib/index.mjs';

const MIN_LENGTH = 20;
const TEST_FILE = /\.(?:spec|test)\.[cm]?[jt]sx?$/u;

try {
  const scope = process.argv[2] ?? '.';
  const first = new Map();
  const findings = [];

  for (const file of await listSourceFiles({ scope, skip: (name) => TEST_FILE.test(name) })) {
    const source = await readSource({ file, scope });

    for (const token of source.code.filter((entry) => entry.kind === 'regex' && entry.value.length >= MIN_LENGTH)) {
      const owner = first.get(token.value);

      if (owner === undefined) {
        first.set(token.value, file);
      } else if (owner !== file) {
        findings.push({ ...locateOffset({ offset: token.start, text: source.text }), label: `this pattern is also written in \`${owner}\`; declare it once and import it`, path: file });
      }
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
