/** Find each ECB cipher name and each call of `createCipher` and `createDecipher`. */
import { runCheck } from './lib/index.mjs';

const DEPRECATED = new Set(['createCipher', 'createDecipher']);

/**
 * Tell whether a string or template token names a cipher in ECB mode, such as `aes-128-ecb`.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {boolean}
 */
function isEcbName({ token }) {
  if (token.kind !== 'string' && token.kind !== 'template') {
    return false;
  }

  const parts = token.value.slice(1, -1).toLowerCase().split('-');

  return parts.length >= 2 && parts.at(-1)?.replaceAll('`', '').replaceAll('}', '') === 'ecb';
}

/**
 * The weak cipher uses in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return code.flatMap((token, index) => {
    if (DEPRECATED.has(token.value) && token.kind === 'identifier' && code[index + 1]?.value === '(') {
      return [{ label: `\`${token.value}\` derives its key and nonce weakly; use \`createCipheriv\` or \`createDecipheriv\` with an authenticated mode such as \`aes-256-gcm\``, offset: token.start }];
    }

    return isEcbName({ token }) ? [{ label: 'ECB encrypts equal blocks to equal ciphertext; use an authenticated mode such as `aes-256-gcm`', offset: token.start }] : [];
  });
}

await runCheck({ inspect });
