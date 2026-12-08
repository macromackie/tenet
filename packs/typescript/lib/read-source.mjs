import { readFile } from 'node:fs/promises';
import * as nodeModule from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { maskSyntax } from './mask-syntax.mjs';
import { matchBrackets } from './match-brackets.mjs';
import { JSX_KINDS } from './scan-jsx.mjs';
import { stripTypeScript } from './strip-ts.mjs';
import { SourceError, tokenizeJsx, tokenizeSource } from './tokenize-source.mjs';

const JSX_FILE = /\.tsx$/u;

/**
 * One source file, read and tokenized. `code` holds the tokens that remain in JavaScript once
 * types are stripped, without comments, and `partners` maps each bracket in `code` to its mate.
 * @typedef {{ readonly code: readonly import('./tokenize-source.mjs').Token[], readonly partners: ReadonlyMap<number, number>, readonly path: string, readonly stripped: string, readonly text: string, readonly tokens: readonly import('./tokenize-source.mjs').Token[] }} Source
 */

/** @typedef {{ readonly file: string, readonly scope: string }} ReadSourceInput */

/**
 * Read one TypeScript file, strip its types with Node's own stripper, and tokenize it. A `.tsx`
 * file is tokenized with JSX first, and its JSX tokens are never blank. Syntax that does not
 * erase, such as an `enum`, is masked first (see `mask-syntax.mjs`), so every valid file reads.
 * A file that is not valid TypeScript fails with a `SourceError` that names the reason.
 * @param {ReadSourceInput} input The scope folder and the file relative to it.
 * @returns {Promise<Source>} The source.
 */
export async function readSource({ file, scope }) {
  const text = await readFile(path.join(scope, file), 'utf-8');
  const { stripped, tokens } = tokenizeFile({ file, text });
  const code = tokens.filter((token) => token.kind !== 'comment' && !token.blank);

  return { code, partners: matchBrackets({ tokens: code }), path: file, stripped, text, tokens };
}

/**
 * The tokens of one file, with the stripped text that decided which of them are blank.
 * @param {{ file: string, text: string }} input
 * @returns {{ stripped: string, tokens: readonly import('./tokenize-source.mjs').Token[] }}
 */
function tokenizeFile({ file, text }) {
  try {
    if (!JSX_FILE.test(file)) {
      const stripped = stripReadable({ jsx: false, masked: text, text, tokens: undefined });

      return { stripped, tokens: tokenizeSource({ stripped, text }) };
    }

    const { masked, tokens } = tokenizeJsx({ text });
    const stripped = stripReadable({ jsx: true, masked, text, tokens });
    const blanked = tokens.map((token) => ({ ...token, blank: !JSX_KINDS.has(token.kind) && /\s/u.test(stripped[token.start] ?? ' ') }));

    return { stripped, tokens: blanked };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    throw new SourceError({ message: `${file}: cannot strip types: ${reason}`, offset: 0 });
  }
}

/**
 * The stripped text of a file that may hold syntax that does not erase. Most files strip as
 * they are; a file the stripper rejects for such syntax is stripped from its masked form, so
 * an `enum` or a parameter property reads like any other code. Other syntax errors still throw.
 * @param {{ jsx: boolean, masked: string, text: string, tokens: readonly import('./tokenize-source.mjs').Token[] | undefined }} input
 * @returns {string}
 */
function stripReadable({ jsx, masked, text, tokens }) {
  try {
    return strip(masked);
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX') {
      throw error;
    }

    const syntax = maskSyntax({ jsx, masked, text, tokens: tokens ?? tokenizeSource({ stripped: text, text }) });

    return syntax.restore(strip(syntax.masked));
  }
}

/**
 * The text with every type replaced by spaces, so offsets stay put. In a `.tsx` file each JSX
 * element is first turned into a plain expression of the same length. It throws Node's own
 * error when the text holds syntax that does not erase, or is not valid TypeScript; `readSource`
 * reads such syntax all the same.
 * @param {{ file: string, text: string }} input
 * @returns {string}
 */
export function stripTypes({ file, text }) {
  return strip(JSX_FILE.test(file) ? tokenizeJsx({ text }).masked : text);
}

/**
 * Strip TypeScript types in place: Node's built-in stripper when available, or our
 * offset-preserving blanker on runtimes (such as Bun) that do not export it.
 * @param {string} masked
 * @returns {string}
 */
function strip(masked) {
  if (typeof nodeModule.stripTypeScriptTypes === 'function') {
    process.removeAllListeners('warning');

    return nodeModule.stripTypeScriptTypes(masked, { mode: 'strip' });
  }

  return stripTypeScript(masked);
}

/**
 * Read each file like `readSource`, in order, and yield its source. A file that cannot be read,
 * because it is missing or is not valid TypeScript, is skipped with one note on standard error.
 * @param {{ files: readonly string[], scope: string }} input The scope folder and the files relative to it.
 * @returns {AsyncGenerator<Source>}
 */
export async function* readSources({ files, scope }) {
  for (const file of files) {
    const source = await readSource({ file, scope }).catch((error) => {
      if (!isUnreadable(error)) {
        throw error;
      }

      noteSkipped({ file, reason: error.message.startsWith(`${file}: `) ? error.message.slice(file.length + 2) : error.message });

      return undefined;
    });

    if (source !== undefined) {
      yield source;
    }
  }
}

/**
 * Write the note for one file a check skips: `check note: skipped <path>: <reason>`, on one line.
 * @param {{ file: string, reason: string }} input The file relative to the scope, and why it is skipped.
 */
export function noteSkipped({ file, reason }) {
  process.stderr.write(`check note: skipped ${file}: ${reason.split('\n')[0]}\n`);
}

/**
 * Tell whether an error says that one file cannot be read: it is not valid source, or the file
 * system refused it. Any other error is a fault of the check and ends it.
 * @param {unknown} error
 * @returns {error is Error}
 */
export function isUnreadable(error) {
  return error instanceof SourceError || (error instanceof Error && 'syscall' in error && 'code' in error);
}
