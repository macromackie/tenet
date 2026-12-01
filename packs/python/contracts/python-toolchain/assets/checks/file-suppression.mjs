/** Find each comment that silences a whole file. */
import { runCheck } from './lib/index.mjs';
import { readSegments, startsWithWord } from './read-comment.mjs';

const FILE_WIDE = [
  ['ruff:', 'noqa'],
  ['flake8:', 'noqa'],
  ['mypy:', 'ignore-errors'],
  ['pylint:', 'skip-file'],
];

/**
 * The file-wide suppressions of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const token of source.tokens.filter((found) => found.kind === 'comment')) {
    for (const segment of readSegments({ token })) {
      const wide = FILE_WIDE.find(([tool, word]) => startsWithWord({ segment, word: tool }) && startsWithWord({ segment: segment.slice(tool.length).trim(), word }));

      if (wide !== undefined) {
        violations.push({ label: `\`${wide[0]} ${wide[1]}\` silences the whole file; silence only the line that needs it`, offset: token.start });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
