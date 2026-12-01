/** Find each Markdown heading in a doc comment other than `# Safety`, outside code fences, and each empty doc comment. */
import { readComments, runCheck } from './lib/index.mjs';

const HEADING = /^#{1,6}\s+(?<title>.+?)\s*#*$/u;
const FENCE = /^(?:```|~~~)/u;

/**
 * The section headings and empty doc comments of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const comment of readComments({ source }).filter(({ doc }) => doc !== '')) {
    let fenced = false;

    for (const { offset, text } of comment.lines) {
      const title = fenced ? undefined : HEADING.exec(text)?.groups?.title;

      fenced = FENCE.test(text) ? !fenced : fenced;

      if (title !== undefined && title !== 'Safety') {
        violations.push({ label: `the doc comment has the section \`${title}\`; write it as prose`, offset });
      }
    }

    if (comment.lines.every(({ text }) => text === '')) {
      violations.push({ label: 'an empty doc comment; write what the item is for', offset: comment.tokens[0]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
