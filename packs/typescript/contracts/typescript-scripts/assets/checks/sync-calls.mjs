/** Find each call of a synchronous Node function, such as `readFileSync`, in a script or one of its helper modules. */
import process from 'node:process';
import { locateOffset, printFindings, readSources } from './lib/index.mjs';
import { listScriptFiles } from './executables.mjs';

const SYNC_CALL = /^[a-z][A-Za-z]*Sync$/u;

try {
  const scope = process.argv[2] ?? '.';
  const findings = [];

  for await (const source of readSources({ files: await listScriptFiles({ scope }), scope })) {
    const file = source.path;

    for (const [index, token] of source.code.entries()) {
      if (token.kind === 'identifier' && SYNC_CALL.test(token.value) && source.code[index + 1]?.value === '(') {
        const label = `\`${token.value}\` blocks the event loop; use the promise form from \`node:fs/promises\` or a promisified call`;

        findings.push({ ...locateOffset({ offset: token.start, text: source.text }), label, path: file });
      }
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
