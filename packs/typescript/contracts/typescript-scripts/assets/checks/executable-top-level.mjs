/** Find each top-level statement of an executable that does work, other than one final call of its main function. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { findFunctions, runCheck, splitStatements } from './lib/index.mjs';
import { isExecutable } from './executables.mjs';

const DECLARATIONS = new Set(['async', 'class', 'const', 'export', 'function', 'import', 'let']);

/**
 * Tell whether a statement only declares: an import, an export, a function, a class, or a
 * binding whose value awaits nothing outside a nested function.
 * @param {{ awaits: ReadonlySet<number>, source: import('./lib/read-source.mjs').Source, statement: { end: number, start: number } }} input
 * @returns {boolean}
 */
function isDeclaration({ awaits, source, statement }) {
  const head = source.code[statement.start];
  const waits = [...awaits].some((index) => index >= statement.start && index < statement.end);
  const isDynamicImport = head?.value === 'import' && source.code[statement.start + 1]?.value === '(';

  return head !== undefined && DECLARATIONS.has(head.value) && !waits && !isDynamicImport;
}

/**
 * Tell whether a statement is one call of a named function, such as `await main();`.
 * @param {{ source: import('./lib/read-source.mjs').Source, statement: { end: number, start: number } }} input
 * @returns {boolean}
 */
function isMainCall({ source, statement }) {
  const { code, partners } = source;
  const start = ['await', 'void'].includes(code[statement.start]?.value ?? '') ? statement.start + 1 : statement.start;
  const close = partners.get(start + 1) ?? -1;
  const end = code[statement.end - 1]?.value === ';' ? statement.end - 1 : statement.end;

  return code[start]?.kind === 'identifier' && code[start + 1]?.value === '(' && close === end - 1;
}

/**
 * The statements of one executable that do work at the top level.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  if (!isExecutable({ file: source.path, text: await readFile(path.join(scope, source.path), 'utf-8') })) {
    return [];
  }

  const { code, partners, text } = source;
  const inner = findFunctions({ source });
  const awaits = new Set(code.flatMap((token, index) => (token.value === 'await' && !inner.some((found) => index >= found.body && index < found.end) ? [index] : [])));
  const statements = splitStatements({ code, end: code.length, partners, start: 0, text });
  const violations = [];

  for (const [index, statement] of statements.entries()) {
    const isLast = index === statements.length - 1;

    if (!isDeclaration({ awaits, source, statement }) && !(isLast && isMainCall({ source, statement }))) {
      violations.push({ label: 'this top-level statement does work; move it into `main` and end the file with one call of it', offset: code[statement.start]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
