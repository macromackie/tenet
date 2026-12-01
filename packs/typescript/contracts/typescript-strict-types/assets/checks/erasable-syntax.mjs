/** Find each file that holds TypeScript syntax that does not erase to JavaScript. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { SourceError, listSourceFiles, noteSkipped, printFindings, stripTypes, tokenizeSource } from './lib/index.mjs';

/** What each unsupported construct is called in the stripper's message, and its first token. */
const CONSTRUCTS = [
  { label: 'an `enum` does not erase to JavaScript; use a union of literals or an object', message: 'enum', word: 'enum' },
  { label: 'a `namespace` with values does not erase to JavaScript; use a module', message: 'namespace', word: 'namespace' },
  { label: 'a `module` block does not erase to JavaScript; use a module file', message: '`module`', word: 'module' },
  { label: 'a parameter property does not erase to JavaScript; assign the field in the constructor', message: 'parameter property', word: 'constructor' },
  { label: '`import =` does not erase to JavaScript; use `import`', message: 'import equals', word: 'import' },
  { label: '`export =` does not erase to JavaScript; use `export`', message: 'export assignment', word: 'export' },
  { label: 'a `<Type>value` assertion does not erase to JavaScript', message: 'angle-bracket', word: '<' },
];

/**
 * The finding for one file whose types do not strip, or none when they do. A file that is not
 * valid TypeScript is skipped with a note.
 * @param {{ file: string, scope: string }} input
 * @returns {Promise<readonly { column: number, label: string, line: number, path: string }[]>}
 */
async function inspectFile({ file, scope }) {
  const text = await readFile(path.join(scope, file), 'utf-8');

  try {
    stripTypes({ file, text });

    return [];
  } catch (error) {
    const isInvalid = error instanceof SourceError || (error instanceof Error && 'code' in error && error.code === 'ERR_INVALID_TYPESCRIPT_SYNTAX');

    if (isInvalid) {
      noteSkipped({ file, reason: error.message });

      return [];
    }

    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX') {
      throw error;
    }

    const construct = CONSTRUCTS.find((entry) => error.message.includes(entry.message));
    const tokens = tokenizeSource({ jsx: file.endsWith('.tsx'), stripped: text, text });
    const token = tokens.find((entry) => entry.kind !== 'comment' && entry.value === construct?.word);
    const before = text.slice(0, token?.start ?? 0);
    const line = before.split('\n').length;
    const column = before.length - before.lastIndexOf('\n');

    return [{ column, label: construct?.label ?? error.message, line, path: file }];
  }
}

try {
  const scope = process.argv[2] ?? '.';
  const findings = [];

  for (const file of await listSourceFiles({ scope })) {
    findings.push(...(await inspectFile({ file, scope })));
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
