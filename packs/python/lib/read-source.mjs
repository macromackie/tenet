import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { locateOffset } from './locate-offset.mjs';
import { matchBrackets } from './match-brackets.mjs';
import { readStatements } from './read-statements.mjs';
import { SourceError, tokenizeSource } from './tokenize-source.mjs';

/**
 * One Python file, read, tokenized and split into statements. `tokens` holds every token,
 * comments included; `code` holds the same tokens without comments, and `partners` maps each
 * bracket in `code` to its mate. `statements` are the module's top-level statements.
 * @typedef {{ readonly code: readonly import('./tokenize-source.mjs').Token[], readonly partners: ReadonlyMap<number, number>, readonly path: string, readonly statements: readonly import('./read-statements.mjs').Statement[], readonly text: string, readonly tokens: readonly import('./tokenize-source.mjs').Token[] }} Source
 */

/** @typedef {{ readonly file: string, readonly scope: string }} ReadSourceInput */

/**
 * Read one Python file and tokenize it. A file that is not valid Python fails with a
 * `SourceError` whose message starts with the path and line, such as `src/a.py:3: ...`.
 * @param {ReadSourceInput} input The scope folder and the file relative to it.
 * @returns {Promise<Source>} The source.
 */
export async function readSource({ file, scope }) {
  const text = await readFile(path.join(scope, file), 'utf-8');

  return parseSource({ file, text });
}

/**
 * Tokenize and split a text that is already in memory, as `readSource` does for a file.
 * @param {{ file: string, text: string }} input The path to report and the text.
 * @returns {Source} The source.
 */
export function parseSource({ file, text }) {
  try {
    const tokens = tokenizeSource({ text });
    const code = tokens.filter((token) => token.kind !== 'comment');
    const partners = matchBrackets({ tokens: code });

    return { code, partners, path: file, statements: readStatements({ code, partners }), text, tokens };
  } catch (error) {
    if (!(error instanceof SourceError)) {
      throw error;
    }

    const { line } = locateOffset({ offset: error.offset, text });

    throw new SourceError({ message: `${file}:${line}: ${error.message}`, offset: error.offset });
  }
}
