/** Find each function whose name starts with no verb of the declared list, predicate prefix, `new`, `into`, `from` or `as`. */
import { isInTest, listDeclarations } from './declarations.mjs';
import { findItems, isTestPath, readTestFiles, runCheck } from './lib/index.mjs';
import { VERBS } from './verbs.mjs';
import { PREDICATES, splitWords } from './words.mjs';

const CONSTRUCTORS = new Set(['as', 'from', 'into', 'new']);

/**
 * The functions of one source whose first word is no verb.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  if ((await readTestFiles({ scope }))(source.path)) {
    return [];
  }

  const items = findItems({ source });
  const violations = [];

  for (const declaration of listDeclarations({ source }).filter((found) => found.kind === 'item' && found.itemKind === 'fn' && !found.fixed && found.name !== 'main')) {
    const first = splitWords({ name: declaration.name })[0];

    if (first !== undefined && !VERBS.has(first) && !PREDICATES.has(first) && !CONSTRUCTORS.has(first) && !isInTest({ declaration, items })) {
      violations.push({ label: `\`${declaration.name}\` starts with \`${first}\`, which is no verb of the list, predicate prefix, \`new\`, \`into\`, \`from\` or \`as\``, offset: source.code[declaration.index]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => isTestPath({ file }) });
