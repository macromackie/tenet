/** Finds the words that several surface files share, with no knowledge of any language. */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MIN_NAME_FILES, MIN_NAME_LENGTH } from './constants.mts';

/** Input of `readSharedNames`. `files` are relative to `root`. */
type ReadSharedNamesInput = { readonly files: readonly string[]; readonly root: string };

/** One file and the shared names that are words of it, sorted. */
type FileNames = { readonly names: readonly string[]; readonly path: string };

type ReadWordsInput = { readonly path: string; readonly root: string };

const WORD = /[A-Za-z_][A-Za-z0-9_]*/gv;
const NUL = 0;

/** The distinct words of one text file of at least 3 characters. A binary file has none. */
async function readWords({ path, root }: ReadWordsInput): Promise<readonly string[]> {
  const full = join(root, path);
  const bytes = await readFile(full);

  if (bytes.includes(NUL)) {
    return [];
  }

  // Each byte is one character, so a byte above 127 ends a word, as it does for grep in the C locale.
  const text = bytes.toString('latin1');
  const words = text.match(WORD) ?? [];
  const long = words.filter((word) => word.length >= MIN_NAME_LENGTH);

  return [...new Set(long)];
}

/**
 * For each file, the words of at least 3 characters that also appear in another of the files. A word two files share
 * is likely a name one defines and another uses, so it is part of the surface whatever the language. Files with no
 * shared word are left out.
 */
export async function readSharedNames({ files, root }: ReadSharedNamesInput): Promise<readonly FileNames[]> {
  const read: { readonly path: string; readonly words: readonly string[] }[] = [];

  for (const path of files) {
    // oxlint-disable-next-line no-await-in-loop -- Files are read one at a time to bound memory on a large surface.
    const words = await readWords({ path, root });

    read.push({ path, words });
  }

  const all = read.flatMap((file) => file.words);
  const wordGroups = Map.groupBy(all, (word) => word);
  const shared = [...wordGroups].filter(([, same]) => same.length >= MIN_NAME_FILES).map(([word]) => word);
  const sharedWords = new Set(shared);
  const named = read.map(({ path, words }) => ({ names: words.filter((word) => sharedWords.has(word)).toSorted(), path }));

  return named.filter((file) => file.names.length > 0);
}
