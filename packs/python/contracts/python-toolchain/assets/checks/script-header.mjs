/** Find each script, a file that starts with `#!`, that lacks the `uv run --script` shebang or the PEP 723 block. */
import { runCheck } from './lib/index.mjs';

const SHEBANG = '#!/usr/bin/env -S uv run --script';

/**
 * Tell whether a source holds a complete `# /// script` block: its opening and closing lines,
 * and only comment lines between them.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
function hasMetadataBlock({ source }) {
  const codeLines = new Set(source.code.filter((token) => !['dedent', 'indent', 'newline'].includes(token.kind)).flatMap((token) => Array.from({ length: token.endLine - token.line + 1 }, (_, offset) => token.line + offset)));
  const comments = source.tokens.filter((token) => token.kind === 'comment' && !codeLines.has(token.line));
  const start = comments.findIndex((token) => token.value.trimEnd() === '# /// script');

  if (start === -1) {
    return false;
  }

  for (let index = start + 1; index < comments.length && comments[index]?.line === (comments[index - 1]?.line ?? 0) + 1; index += 1) {
    if (comments[index]?.value.trimEnd() === '# ///') {
      return true;
    }
  }

  return false;
}

/**
 * The script-header violations of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  if (!source.text.startsWith('#!')) {
    return [];
  }

  const violations = [];

  if (source.text.split('\n')[0]?.trimEnd() !== SHEBANG) {
    violations.push({ label: `the first line of a script is \`${SHEBANG}\``, offset: 0 });
  }

  if (!hasMetadataBlock({ source })) {
    violations.push({ label: 'a script has a `# /// script` metadata block that ends with `# ///`', offset: 0 });
  }

  return violations;
}

await runCheck({ inspect });
