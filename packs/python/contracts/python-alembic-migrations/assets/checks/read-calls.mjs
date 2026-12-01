/** Read calls of migration operations such as `op.create_index(...)`. */
import { readStringBody, splitArguments } from './lib/index.mjs';

/**
 * One call: the index of its receiver, its arguments split into positional strings and keywords.
 * @typedef {{ readonly first: number, readonly keywords: ReadonlyMap<string, readonly import('./lib/tokenize-source.mjs').Token[]>, readonly open: number, readonly positional: readonly (string | undefined)[] }} Call
 */

/**
 * Every call of `<receiver>.<method>(...)` in a source, for the given receivers and method.
 * A positional argument that is one plain string is read as its text, any other as undefined.
 * @param {{ method: string, receivers: ReadonlySet<string>, source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly Call[]}
 */
export function readCalls({ method, receivers, source }) {
  const { code, partners } = source;
  const calls = [];

  for (let index = 0; index + 3 < code.length; index += 1) {
    const isCall = receivers.has(code[index]?.value ?? '') && code[index + 1]?.value === '.' && code[index + 2]?.value === method && code[index + 3]?.value === '(';

    if (!isCall || code[index - 1]?.value === '.') {
      continue;
    }

    const keywords = new Map();
    const positional = [];

    for (const part of splitArguments({ code, open: index + 3, partners })) {
      const tokens = code.slice(part.from, part.to);

      if (tokens[1]?.value === '=' && tokens[0]?.kind === 'name') {
        keywords.set(tokens[0].value, tokens.slice(2));
      } else {
        positional.push(tokens.length === 1 && tokens[0]?.kind === 'string' ? readStringBody({ token: tokens[0] }) : undefined);
      }
    }

    calls.push({ first: index, keywords, open: index + 3, positional });
  }

  return calls;
}
