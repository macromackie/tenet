/** Find each dataclass without `kw_only=True`, and each owned function that declares `*args` or `/`. */
import { findDefinitions, runCheck, splitArguments } from './lib/index.mjs';
import { isOwned, readParameters } from './owned-functions.mjs';

const DATACLASS = /(?:^|\.)dataclass$/u;

/**
 * Tell whether a decorator call passes `kw_only=True`.
 * @param {{ decorator: import('./lib/find-definitions.mjs').Decorator, source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
function passesKeywordOnly({ decorator, source }) {
  const { code, partners } = source;

  if (decorator.open === -1) {
    return false;
  }

  return splitArguments({ code, open: decorator.open, partners }).some((part) => part.to - part.from === 3 && code.slice(part.from, part.to).map((token) => token.value).join(' ') === 'kw_only = True');
}

/**
 * The positional declarations of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const definition of findDefinitions({ source })) {
    for (const decorator of definition.decorators.filter((found) => DATACLASS.test(found.name) && !passesKeywordOnly({ decorator: found, source }))) {
      violations.push({ label: 'this dataclass can be built by position; declare it with `kw_only=True`', offset: source.code[decorator.statement.from]?.start ?? 0 });
    }

    const parameters = isOwned({ definition, source }) ? readParameters({ definition, source, splitArguments }) : [];

    for (const parameter of parameters.filter((found) => found.first === '/' || (found.first === '*' && found.second !== ''))) {
      violations.push({ label: 'this function takes positional arguments; take named keyword-only parameters instead', offset: source.code[parameter.index]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
