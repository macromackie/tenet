/** Read a JSON file that may hold comments and trailing commas, as `tsconfig.json` does. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The text with its comments and trailing commas removed, found by walking the characters.
 * @param {{ text: string }} input
 * @returns {string}
 */
function stripJsonc({ text }) {
  let out = '';
  let index = 0;

  while (index < text.length) {
    const char = text[index] ?? '';
    const pair = text.slice(index, index + 2);

    if (char === '"') {
      let end = index + 1;

      while (end < text.length && text[end] !== '"') {
        end += text[end] === '\\' ? 2 : 1;
      }

      out += text.slice(index, end + 1);
      index = end + 1;
    } else if (pair === '//') {
      index = text.indexOf('\n', index) === -1 ? text.length : text.indexOf('\n', index);
    } else if (pair === '/*') {
      index = text.indexOf('*/', index) === -1 ? text.length : text.indexOf('*/', index) + 2;
    } else {
      out += char;
      index += 1;
    }
  }

  return dropTrailingCommas({ text: out });
}

/**
 * The text without a comma that only precedes `}` or `]`.
 * @param {{ text: string }} input
 * @returns {string}
 */
function dropTrailingCommas({ text }) {
  let out = '';
  let inString = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? '';

    if (inString) {
      out += char;
      inString = char !== '"' || text[index - 1] === '\\';
    } else if (char === ',' && ['}', ']'].includes(text.slice(index + 1).trimStart()[0] ?? '')) {
      continue;
    } else {
      out += char;
      inString = char === '"';
    }
  }

  return out;
}

/**
 * Parse a JSON file under the scope. It throws when the file is not JSON.
 * @param {{ file: string, scope: string }} input
 * @returns {Promise<Record<string, unknown>>}
 */
export async function readJson({ file, scope }) {
  const text = await readFile(path.join(scope, file), 'utf-8');

  try {
    return JSON.parse(stripJsonc({ text }));
  } catch (error) {
    throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
