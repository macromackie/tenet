/** Finds declared top-level public surface symbols shared across multiple files, skipping comments and local noise. */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MIN_NAME_FILES } from './constants.mts';
import { type FileSymbols, parseFileSymbols } from './extract-declarations.mts';

/** Input of `readSharedNames`. `files` are relative to `root`. */
type ReadSharedNamesInput = { readonly files: readonly string[]; readonly root: string };

/** One file and the shared surface symbols it declares, sorted. */
type FileNames = { readonly names: readonly string[]; readonly path: string };

type ReadFileSymbolsInput = { readonly path: string; readonly root: string };

const NUL = 0;

/** Reads the distinct code words and top-level public declared symbols of one text file. A binary file has none. */
async function readFileSymbols({ path, root }: ReadFileSymbolsInput): Promise<FileSymbols> {
  const full = join(root, path);
  const bytes = await readFile(full);

  if (bytes.includes(NUL)) {
    return { declared: [], path, words: [] };
  }

  // Each byte is one character, so a byte above 127 ends a word, as it does for grep in the C locale.
  const text = bytes.toString('latin1');

  return parseFileSymbols({ path, text });
}

/**
 * For each file, returns the top-level public declared symbols that also appear in at least one other surface file.
 * Comments, keywords, private top-level JS/TS/Rust bindings, and local variables are excluded so internal refactors
 * are never blocked while the public cross-file surface stays protected. Files declaring no shared symbol are left out.
 */
export async function readSharedNames({ files, root }: ReadSharedNamesInput): Promise<readonly FileNames[]> {
  const read: FileSymbols[] = [];

  for (const path of files) {
    // oxlint-disable-next-line no-await-in-loop -- Files are read one at a time to bound memory on a large surface.
    const symbols = await readFileSymbols({ path, root });

    read.push(symbols);
  }

  const allWords = read.flatMap((file) => file.words);
  const wordGroups = Map.groupBy(allWords, (word) => word);
  const shared = [...wordGroups].filter(([, same]) => same.length >= MIN_NAME_FILES).map(([word]) => word);
  const multiFileWords = new Set(shared);

  const named = read.map(({ declared, path }) => ({
    names: declared.filter((name) => multiFileWords.has(name)).toSorted(),
    path,
  }));

  return named.filter((file) => file.names.length > 0);
}
