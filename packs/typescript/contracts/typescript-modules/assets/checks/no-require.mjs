/** Find each `require()` call and each `module.exports`. */
import { runCheck } from './lib/index.mjs';

/**
 * The CommonJS loads and exports in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const previous = code[index - 1]?.value;
    const free = previous !== '.' && previous !== 'function' && token.kind === 'identifier';

    if (free && token.value === 'require' && code[index + 1]?.value === '(') {
      violations.push({ label: '`require()` loads a module outside the module graph; use `import`', offset: token.start });
    }

    if (free && token.value === 'module' && code[index + 1]?.value === '.' && code[index + 2]?.value === 'exports') {
      violations.push({ label: '`module.exports` is CommonJS; use `export`', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
