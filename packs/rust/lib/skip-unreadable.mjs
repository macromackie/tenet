/**
 * A check never ends as an error because of one file. A file it cannot read, such as a test
 * fixture with a deliberate syntax error, is skipped with one note line on standard error.
 */
import process from 'node:process';
import { readSource } from './read-source.mjs';
import { SourceError } from './tokenize-source.mjs';

/** @type {Set<string>} */
const NOTED = new Set();

/**
 * Read one file, or skip it when it cannot be read: a file that is not valid source or cannot
 * be opened is named once on standard error as `check note: skipped <path>: <reason>`, and the
 * result is undefined. Any other error is a fault of the check and is thrown.
 * @template T
 * @param {{ file: string, read: () => T | Promise<T> }} input The path relative to the scope, and how to read it.
 * @returns {Promise<T | undefined>}
 */
export async function skipUnreadable({ file, read }) {
  try {
    return await read();
  } catch (error) {
    const reason = describeUnreadable({ error, file });

    if (reason === undefined) {
      throw error;
    }

    if (!NOTED.has(file)) {
      NOTED.add(file);
      process.stderr.write(`check note: skipped ${file}: ${reason}\n`);
    }

    return undefined;
  }
}

/**
 * Read every file as a Rust source, in order, and skip each one that cannot be read.
 * @param {{ files: readonly string[], scope: string }} input The paths relative to the scope.
 * @returns {Promise<readonly import('./read-source.mjs').Source[]>} The sources that could be read.
 */
export async function readSources({ files, scope }) {
  const sources = [];

  for (const file of files) {
    const source = await skipUnreadable({ file, read: () => readSource({ file, scope }) });

    if (source !== undefined) {
      sources.push(source);
    }
  }

  return sources;
}

/**
 * Why a file could not be read, or undefined when the error is not about the file: a scan
 * failure, whose message starts with the path and line, or a failure to open it.
 * @param {{ error: unknown, file: string }} input
 * @returns {string | undefined}
 */
function describeUnreadable({ error, file }) {
  if (error instanceof SourceError) {
    return error.message.startsWith(`${file}:`) ? error.message.slice(file.length + 1).replace(/^(\d+): /u, 'line $1: ') : error.message;
  }

  const code = /** @type {NodeJS.ErrnoException} */ (error).code;

  return error instanceof Error && typeof code === 'string' && 'syscall' in error ? `cannot open it (${code})` : undefined;
}
