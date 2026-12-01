/** The words of a text that could name a package or a file path, found by walking its characters. */

const WORD_CHARACTERS = new Set([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789@/._-']);

/**
 * The runs of path and package-name characters in a text, each as written.
 * @param {{ text: string }} input
 * @returns {ReadonlySet<string>}
 */
export function listWords({ text }) {
  const words = new Set();
  let run = '';

  for (const char of `${text} `) {
    if (WORD_CHARACTERS.has(char)) {
      run += char;
    } else if (run !== '') {
      words.add(run);
      run = '';
    }
  }

  return words;
}

/**
 * Tell whether any word names a file, in whole or by its tail: `./src/router.js` names `app/src/router`.
 * @param {{ stem: string, words: ReadonlySet<string> }} input
 * @returns {boolean}
 */
export function isNamedByPath({ stem, words }) {
  const tail = stem.split('/').slice(-2).join('/');

  return [...words].some((word) => {
    const dot = word.lastIndexOf('.');
    const bare = dot > word.lastIndexOf('/') ? word.slice(0, dot) : word;
    const trimmed = bare.split('/').filter((part) => part !== '.' && part !== '..').join('/');

    return trimmed === stem || (trimmed.includes('/') && trimmed.length >= tail.length && trimmed.endsWith(tail) && tail.includes('/')) || (trimmed !== '' && stem.endsWith(`/${trimmed}`) && trimmed.includes('/'));
  });
}
