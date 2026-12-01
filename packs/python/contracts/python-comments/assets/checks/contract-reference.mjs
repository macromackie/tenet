/** Find each comment that names a repository contract, by number, name or path, or a review tool as the reason. */
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { runCheck } from './lib/index.mjs';

const GENERIC = [
  /\.contracts\b/u,
  /\bCONTRACT\.md\b/u,
  /\bcontracts?\s+#?\d+\b/iu,
  /\bcontracts?\s+[a-z][a-z0-9]*(?:-[a-z0-9]+)+\b/iu,
  /\b\d{3}-[a-z]+(?:-[a-z0-9]+)+\b/u,
];

/**
 * A review tool given as the cause of the code: the tool flags, reports or requires it, or the code is there for,
 * per or to satisfy the tool. A comment that only names the tool as a program the code runs states no reason.
 */
const TOOL = '(?:coderabbit|tenet)';
const CITED_TOOLS = [
  new RegExp(`\\b${TOOL}\\s+(?:asked|asks|complained|complains|demanded|demands|flagged|flags|prefers|reported|reports|required|requires|said|says|suggested|suggests|wanted|wants)\\b`, 'iu'),
  new RegExp(`\\b(?:appease|because\\s+of|by|for|per|please|satisfy|silence)\\s+(?:the\\s+)?${TOOL}\\b`, 'iu'),
  new RegExp(`\\b${TOOL}'s\\s+(?:check|clause|contract|finding|lint|review|rule)\\b`, 'iu'),
];

/**
 * The names of the contracts under `<scope>/.contracts/`, each as written and without its
 * number prefix, when it has a hyphen.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly string[]>}
 */
async function readContractNames({ scope }) {
  const folder = path.join(scope, '.contracts');
  const entries = existsSync(folder) ? await readdir(folder, { withFileTypes: true }) : [];
  const names = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);

  return names.flatMap((name) => [name, name.replace(/^\d+-/u, '')]).filter((name) => name.includes('-'));
}

await runCheck({
  inspect: async ({ scope, source }) => {
    const names = await readContractNames({ scope });
    const known = names.map((name) => new RegExp(`(?<![\\w-])${name.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&')}(?![\\w-])`, 'iu'));

    return source.tokens
      .filter((token) => token.kind === 'comment' && [...GENERIC, ...CITED_TOOLS, ...known].some((pattern) => pattern.test(token.value)))
      .map((token) => ({ label: 'state the reason itself instead of naming a contract or review tool', offset: token.start }));
  },
});
