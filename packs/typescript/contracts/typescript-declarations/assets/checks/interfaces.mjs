/** Find each `interface` declaration that does not augment a dependency's declaration inside `declare module` or `declare global`. */
import { runCheck } from './lib/index.mjs';
import { readAllTokens } from './type-tokens.mjs';

/**
 * Tell whether the block that opens at `open` is the body of `declare module '...'` or `declare global`.
 * @param {{ all: readonly import('./lib/tokenize-source.mjs').Token[], open: number }} input
 * @returns {boolean}
 */
function isAugmentation({ all, open }) {
  const last = all[open - 1];
  const isGlobal = last?.value === 'global' && all[open - 2]?.value === 'declare';
  const isModule = last?.kind === 'string' && all[open - 2]?.value === 'module' && all[open - 3]?.value === 'declare';

  return isGlobal || isModule;
}

/**
 * The interfaces in one source that augment nothing.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { all, partners } = readAllTokens({ source });
  const augmentations = [...partners.entries()].filter(([open, close]) => open < close && all[open]?.value === '{' && isAugmentation({ all, open }));
  const violations = [];

  for (const [index, token] of all.entries()) {
    const isDeclaration = token.value === 'interface' && token.blank && all[index - 1]?.value !== '.' && all[index + 1]?.kind === 'identifier';
    const isAugmenting = augmentations.some(([open, close]) => index > open && index < close);

    if (isDeclaration && !isAugmenting) {
      violations.push({ label: `\`${all[index + 1]?.value}\` is an \`interface\`; declare it with \`type ${all[index + 1]?.value} = { ... }\``, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
