/** Tell which functions a project owns the signature of. */

const OVERRIDES = new Set(['override', 'typing.override', 'typing_extensions.override']);
const DUNDER = /^__\w+__$/u;

/**
 * Tell whether a function's signature is the project's own: not a dunder method, not marked
 * `@override` and not a property setter or deleter, whose signatures are fixed elsewhere.
 * @param {{ definition: import('./lib/find-definitions.mjs').Definition, source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
export function isOwned({ definition, source }) {
  const name = source.code[definition.name]?.value ?? '';
  const fixed = definition.decorators.some((decorator) => OVERRIDES.has(decorator.name) || /\.(?:deleter|setter)$/u.test(decorator.name));

  return definition.kind === 'def' && definition.open !== -1 && !DUNDER.test(name) && !fixed;
}

/**
 * The parameters of a function, each as its first token's value and the index of that token.
 * @param {{ definition: import('./lib/find-definitions.mjs').Definition, source: import('./lib/read-source.mjs').Source, splitArguments: typeof import('./lib/split-arguments.mjs').splitArguments }} input
 * @returns {readonly { first: string, index: number, second: string }[]}
 */
export function readParameters({ definition, source, splitArguments }) {
  const { code, partners } = source;

  return splitArguments({ code, open: definition.open, partners }).map((part) => ({
    first: code[part.from]?.value ?? '',
    index: part.from,
    second: part.to - part.from > 1 ? (code[part.from + 1]?.value ?? '') : '',
  }));
}
