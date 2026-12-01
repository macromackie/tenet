/** Find each `static mut`, each `static` that holds a lock, cell, atomic or lazy value, and each `thread_local!`. */
import { findItems, runCheck } from './lib/index.mjs';

const HOLDERS = /^(?:Atomic\w+|Cell|LazyCell|LazyLock|Lazy|Mutex|OnceCell|OnceLock|RefCell|RwLock|SyncUnsafeCell|UnsafeCell)$/u;
const MACROS = new Set(['lazy_static', 'thread_local']);

/**
 * The global mutable state that one source declares.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const item of findItems({ source }).filter((found) => found.kind === 'static')) {
    const mutable = code[item.keyword + 1]?.value === 'mut';
    const typeEnd = code.findIndex((token, index) => index > item.keyword && (token.value === '=' || index >= item.end));
    const holder = code.slice(item.keyword, typeEnd).find((token) => HOLDERS.test(token.name));

    if (mutable || holder !== undefined) {
      const what = mutable ? '`static mut`' : `a \`static\` that holds \`${holder?.value ?? ''}\``;

      violations.push({ label: `${what} is global mutable state; pass the state to the code that needs it`, offset: code[item.first]?.start ?? 0 });
    }
  }

  for (const [index, token] of code.entries()) {
    if (MACROS.has(token.value) && code[index + 1]?.value === '!' && code[index - 1]?.value !== '.') {
      violations.push({ label: `\`${token.value}!\` declares global mutable state; pass the state to the code that needs it`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
