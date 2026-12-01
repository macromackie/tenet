/** Find each comment that carries a copyright or license notice. */
import { readComments, runCheck } from './lib/index.mjs';

const NOTICES = [/SPDX-License-Identifier/u, /\bCopyright\b\s*(?:\(c\)|©|\d{4})/iu, /©/u, /\bLicensed under\b/iu];

/**
 * The comments of one source that hold a notice, once per comment.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const comment of readComments({ source })) {
    const line = comment.lines.find(({ text }) => NOTICES.some((notice) => notice.test(text)));

    if (line !== undefined) {
      violations.push({ label: 'a copyright or license notice; the repository license covers the file', offset: line.offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
