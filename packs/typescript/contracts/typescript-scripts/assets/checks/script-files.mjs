/** Find each executable that is not an `.mts` file starting with `#!/usr/bin/env node`. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { printFindings } from './lib/index.mjs';
import { listExecutables } from './executables.mjs';

const SHEBANG = '#!/usr/bin/env node\n';

try {
  const scope = process.argv[2] ?? '.';
  const findings = [];

  for (const file of await listExecutables({ scope })) {
    const text = await readFile(path.join(scope, file), 'utf-8');

    if (!file.endsWith('.mts')) {
      findings.push({ column: 1, label: 'a script is an `.mts` file, which Node runs as an ES module with types stripped', line: 1, path: file });
    } else if (!text.startsWith(SHEBANG)) {
      findings.push({ column: 1, label: 'a script starts with exactly `#!/usr/bin/env node`, with no loader or runner', line: 1, path: file });
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
