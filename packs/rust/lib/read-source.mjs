import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { matchBrackets } from './match-brackets.mjs';
import { locateOffset } from './locate-offset.mjs';
import { SourceError, tokenizeSource } from './tokenize-source.mjs';

/**
 * One source file, read and tokenized. `code` holds the tokens without comments, and `partners`
 * maps each bracket in `code` to its mate.
 * @typedef {{ readonly code: readonly import('./tokenize-source.mjs').Token[], readonly partners: ReadonlyMap<number, number>, readonly path: string, readonly text: string, readonly tokens: readonly import('./tokenize-source.mjs').Token[] }} Source
 */

/** @typedef {{ readonly file: string, readonly scope: string }} ReadSourceInput */

/**
 * Read one Rust file and tokenize it. A file that does not tokenize fails with a `SourceError`.
 * @param {ReadSourceInput} input The scope folder and the file relative to it.
 * @returns {Promise<Source>} The source.
 */
export async function readSource({ file, scope }) {
  const text = await readFile(path.join(scope, file), 'utf-8');

  return parseSource({ file, text });
}

/**
 * Tokenize Rust text that is already in memory, such as a test input. A scan failure names the
 * file and line.
 * @param {{ file: string, text: string }} input The path to report and the text.
 * @returns {Source} The source.
 */
export function parseSource({ file, text }) {
  let tokens = [];

  try {
    tokens = tokenizeSource({ text });
  } catch (error) {
    if (!(error instanceof SourceError)) {
      throw error;
    }

    const { line } = locateOffset({ offset: error.offset, text });

    throw new SourceError({ message: `${file}:${line}: ${error.message}`, offset: error.offset });
  }

  const code = tokens.filter((token) => token.kind !== 'comment');

  return { code, partners: matchBrackets({ tokens: code }), path: file, text, tokens };
}
