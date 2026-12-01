/** Find each owned function with a parameter, other than a leading `self` or `cls`, before `*`. */
import { findDefinitions, runCheck, splitArguments } from './lib/index.mjs';
import { isOwned, readParameters } from './owned-functions.mjs';

/** A ruff suppression of its positional-argument rule, which the house writes where a dependency fixes a signature. */
const SUPPRESSION = /\b(?:noqa|ruff:\s*ignore)\b[^#]*\b(?:PLR0917|too-many-positional-arguments)\b/u;

/**
 * Tell whether a comment in the header of a function, from its name to its closing parenthesis, suppresses ruff's
 * positional-argument rule, so the signature is fixed by the dependency that calls it.
 * @param {{ definition: import('./lib/find-definitions.mjs').Definition, source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
function isSuppressed({ definition, source }) {
  const first = source.code[definition.name]?.line ?? 0;
  const last = source.code[source.partners.get(definition.open) ?? definition.open]?.line ?? first;

  return source.tokens.some((token) => token.kind === 'comment' && token.line >= first && token.line <= last && SUPPRESSION.test(token.value));
}

/**
 * The first positional parameter of a function, as an index into `source.code`, or -1.
 * @param {{ parameters: readonly { first: string, index: number }[] }} input
 * @returns {number}
 */
function findPositional({ parameters }) {
  for (const [position, parameter] of parameters.entries()) {
    if (parameter.first === '*' || parameter.first === '**') {
      return -1;
    }

    const receiver = position === 0 && (parameter.first === 'self' || parameter.first === 'cls');

    if (!receiver && parameter.first !== '/') {
      return parameter.index;
    }
  }

  return -1;
}

/**
 * The owned functions with positional parameters in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const definition of findDefinitions({ source })) {
    const positional = isOwned({ definition, source }) && !isSuppressed({ definition, source }) ? findPositional({ parameters: readParameters({ definition, source, splitArguments }) }) : -1;

    if (positional !== -1) {
      violations.push({ label: 'this parameter can be passed by position; declare it after `*` so every call names it', offset: source.code[positional]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
