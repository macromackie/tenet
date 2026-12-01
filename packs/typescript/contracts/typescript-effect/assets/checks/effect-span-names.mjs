/** Find each `Effect.fn`, `Effect.withSpan` and `Effect.withSpanScoped` whose operation name is not a nonempty string literal. */
import { findMembers, readArguments, readEffectNames } from './effect-source.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * Tell whether an argument is one string, or a template without substitutions, and whether it has text.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], range: { end: number, start: number } | undefined }} input
 * @returns {'empty' | 'literal' | 'other'}
 */
function readName({ code, range }) {
  const token = range === undefined ? undefined : code[range.start];
  const single = range !== undefined && range.end - range.start === 1;
  const literal = token?.kind === 'string' || (token?.kind === 'template' && !token.value.includes('${'));

  if (!single || !literal) {
    return 'other';
  }

  return (token?.value.length ?? 0) > 2 ? 'literal' : 'empty';
}

/**
 * The calls of one source that name an operation with anything but a nonempty string literal.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const names = readEffectNames({ source });

  if (names === undefined) {
    return [];
  }

  const { code, partners } = source;

  return findMembers({ code, members: ['fn', 'withSpan', 'withSpanScoped'], module: 'Effect', names }).flatMap((index) => {
    const args = code[index + 1]?.value === '(' ? readArguments({ code, open: index + 1, partners }) : [];
    const first = readName({ code, range: args[0] });
    const second = code[index]?.value === 'fn' ? 'other' : readName({ code, range: args[1] });
    const name = first === 'other' ? second : first;

    return args.length === 0 || name === 'literal' ? [] : [{ label: `\`Effect.${code[index]?.value}\` takes a nonempty string literal as the operation name, so traces can be searched`, offset: code[index - 2]?.start ?? 0 }];
  });
}

await runCheck({ inspect });
