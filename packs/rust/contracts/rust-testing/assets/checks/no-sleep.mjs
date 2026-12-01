/** Find each `thread::sleep`, `tokio::time::sleep` and other sleep call in test code. */
import { findItems, findTestSpans, isInSpans, readTestFiles, runCheck } from './lib/index.mjs';

const SLEEPS = new Set(['sleep', 'sleep_ms', 'sleep_until']);
const CLOCKS = new Set(['task', 'thread', 'time']);

/**
 * The names under which the file imports a sleep function from a thread, task or time module.
 * @param {{ items: readonly import('./lib/find-items.mjs').Item[], source: import('./lib/read-source.mjs').Source }} input
 * @returns {ReadonlySet<string>}
 */
function readImports({ items, source }) {
  const names = new Set();

  for (const item of items.filter((found) => found.kind === 'use')) {
    const tokens = source.code.slice(item.keyword + 1, item.end);

    if (!tokens.some((token) => CLOCKS.has(token.value))) {
      continue;
    }

    for (const [index, token] of tokens.entries()) {
      if (SLEEPS.has(token.value) && tokens[index + 1]?.value === 'as') {
        names.add(tokens[index + 2]?.value ?? '');
      } else if (SLEEPS.has(token.value)) {
        names.add(token.value);
      } else if (token.value === '*') {
        SLEEPS.forEach((name) => names.add(name));
      }
    }
  }

  return names;
}

/**
 * The sleep calls inside the test code of one source.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  const { code } = source;
  const items = findItems({ source });
  const spans = findTestSpans({ items });
  const wholeFile = (await readTestFiles({ scope }))(source.path);
  const imported = readImports({ items, source });
  const violations = [];

  for (const [index, token] of code.entries()) {
    const before = code[index - 1]?.value;
    const qualified = before === '::' && CLOCKS.has(code[index - 2]?.value ?? '') && SLEEPS.has(token.value);
    const bare = before !== '::' && before !== '.' && before !== 'fn' && imported.has(token.value);
    const call = code[index + 1]?.value === '(' && token.kind === 'identifier' && (qualified || bare);

    if (call && (wholeFile || isInSpans({ index, spans }))) {
      violations.push({ label: `\`${token.value}\` waits for time instead of the event; wait on the event itself`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
