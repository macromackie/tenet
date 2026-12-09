/** Find each comment that names a repository contract, by number, name or path, or a review tool. */
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { readComments, runCheck } from './lib/index.mjs';

const TOOL = '(?:tenet|coderabbit|codacy|sonarqube|deepsource|review\\s+bot|review\\s+tool|linter\\s+bot)';

const PATTERNS = [
  /\.contracts\/[\w-]/u,
  /[\w-]\/CONTRACT\.md\b/u,
  /\bcontracts?\s+#?\d+/iu,
  /\b\d{3}-[a-z]+(?:-[a-z]+)+\b/u,
  new RegExp(`\\b${TOOL}\\s+(?:asked|asks|complained|complains|demanded|demands|flagged|flags|prefers|rejected|rejects|reported|reports|required|requires|said|says|suggested|suggests|wanted|wants)\\b`, 'iu'),
  new RegExp(`\\b(?:required|flagged|demanded|rejected)\\s+by\\s+(?:the\\s+)?${TOOL}\\b`, 'iu'),
  new RegExp(`\\bto\\s+(?:satisfy|pass|appease|silence|please)\\s+(?:the\\s+)?${TOOL}\\b`, 'iu'),
  new RegExp(`\\b${TOOL}'s\\s+(?:check|clause|contract|finding|lint|review|rule)\\b`, 'iu'),
];

const TEST_FILE = /(?:^|\/)tests\/|(?:^|\/)[^/]+_tests?\.rs$/u;

/** A test's citation of the clause it proves, such as `Clause (sandbox): ...`. */
const CITATION = /^Clause\b/u;

/**
 * The patterns of the contract folders under every `.contracts` folder of the scope, with and without their number.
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
