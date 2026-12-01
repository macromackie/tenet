/** Find each comment that names a repository contract, by number, name or path, or a review tool. */
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { readComments } from './comment-text.mjs';
import { runCheck } from './lib/index.mjs';

const PATTERNS = [
  /\.contracts\/[\w-]/u,
  /[\w-]\/CONTRACT\.md\b/u,
  /\bcontracts?\s+#?\d+/iu,
  /\b\d{3}-[a-z]+(?:-[a-z]+)+\b/u,
  /\b(?:tenet|coderabbit|codacy|sonarqube|deepsource)\s+(?:requires|flags|demands|rejects|complains|wants)\b/iu,
  /\b(?:required|flagged|demanded|rejected) by (?:the )?(?:tenet|coderabbit|codacy|sonarqube|deepsource)\b/iu,
  /\bto (?:satisfy|pass|appease|silence|please) (?:the )?(?:tenet|coderabbit|codacy|sonarqube|deepsource)\b/iu,
];

const TEST_FILE = /(?:^|\/)(?:tests?\/|[^/]+\.(?:test|spec)\.[^/]+$)/u;

/** A test's citation of the clause it proves, such as `Clause (sandbox): ...` or `Clause: lead/...`. */
const CITATION = /^Clause\b/u;

/**
 * The patterns of the contract folders under every `.contracts` folder of the scope, with and without their number. A
 * name of several words, such as `worker-protocol`, is a reference wherever it stands. A name of one word, such as
 * `sandbox`, is also a plain word, so it is a reference only next to the word `contract`, and not after `a` or `one`,
 * as in `a report contract`.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly RegExp[]>}
 */
async function readContractNames({ scope }) {
  const entries = await readdir(scope, { recursive: true, withFileTypes: true });
  const names = new Set();

  for (const entry of entries) {
    const parent = path.relative(scope, entry.parentPath).split(path.sep);

    if (entry.isDirectory() && parent.at(-1) === '.contracts') {
      names.add(entry.name);
      names.add(entry.name.replace(/^\d+-/u, ''));
    }
  }

  return [...names].toSorted().map((name) => {
    const escaped = name.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);

    if (name.includes('-')) {
      return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`, 'iu');
    }

    return new RegExp(`\\bcontracts?\\s+\`?${escaped}\`?(?![\\w-])|(?<!\\b(?:an?|any|each|every|one)\\s+)(?<![\\w-])\`?${escaped}\`?\\s+contracts?\\b`, 'iu');
  });
}

const names = await readContractNames({ scope: process.argv[2] ?? '.' }).catch((error) => {
  process.stderr.write(`check error: ${error.message}\n`);
  process.exit(2);
});

/**
 * The comments that point at a contract or a review tool.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const isTest = TEST_FILE.test(source.path);

  return readComments({ source }).flatMap((comment) =>
    comment.lines.flatMap((line) => {
      const cited = isTest && CITATION.test(line.text);
      const named = !cited && [...PATTERNS, ...names].some((pattern) => pattern.test(line.text));

      return named ? [{ label: 'a comment names a contract or a review tool; state the reason for the code instead', offset: line.offset }] : [];
    }),
  );
}

await runCheck({ inspect });
