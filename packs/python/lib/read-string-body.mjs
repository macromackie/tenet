/** @typedef {{ readonly token: import('./tokenize-source.mjs').Token }} ReadStringBodyInput */

/**
 * The text between the quotes of a string token, with its escapes left as written.
 * @param {ReadStringBodyInput} input A token of kind `string`.
 * @returns {string} The body.
 */
export function readStringBody({ token }) {
  const prefix = token.prefix ?? '';
  const quote = token.quote ?? '';

  return token.value.slice(prefix.length + quote.length, token.value.length - quote.length);
}
