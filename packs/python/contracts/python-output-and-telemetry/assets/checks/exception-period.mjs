/** Find each `raise` of an exception whose message string ends with a period. */
import { readStringBody, runCheck, splitArguments, walkStatements } from './lib/index.mjs';

const MESSAGE_KEYWORDS = new Set(['detail', 'message', 'msg']);

/**
 * The tokens of the message of one argument range, or an empty list when the argument is not a
 * string literal: its run of adjacent strings, which may be formatted with `.format(...)` or `%`.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], from: number, to: number }} input
 * @returns {readonly import('./lib/tokenize-source.mjs').Token[]}
 */
function readMessage({ code, from, to }) {
  let end = from;

  while (end < to && code[end]?.kind === 'string') {
    end += 1;
  }

  const next = code[end];
  const formatted = end === to || next?.value === '%' || (next?.value === '.' && code[end + 1]?.value === 'format');

  return end > from && formatted ? code.slice(from, end) : [];
}

/**
 * The exception messages that end with a period in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      if (statement.keyword !== 'raise') {
        return;
      }

      let open = statement.from + 1;

      while (code[open]?.kind === 'name' && code[open + 1]?.value === '.') {
        open += 2;
      }

      if (code[open]?.kind !== 'name' || code[open + 1]?.value !== '(') {
        return;
      }

      const messages = [];
      let positional = false;

      for (const { from, to } of splitArguments({ code, open: open + 1, partners })) {
        const keyword = code[from]?.kind === 'name' && code[from + 1]?.value === '=';

        if (keyword && MESSAGE_KEYWORDS.has(code[from]?.value ?? '')) {
          messages.push(readMessage({ code, from: from + 2, to }));
        } else if (!keyword && !positional && !['*', '**'].includes(code[from]?.value ?? '')) {
          const message = readMessage({ code, from, to });

          positional = message.length > 0;
          messages.push(message);
        }
      }

      for (const tokens of messages) {
        const last = tokens.at(-1);

        if (last !== undefined && readStringBody({ token: last }).trimEnd().endsWith('.')) {
          violations.push({ label: 'this exception message ends with a period; drop it, because messages are joined into longer ones', offset: last.start });
        }
      }
    },
  });

  return violations;
}

await runCheck({ inspect });
