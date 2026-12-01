/** Find each `Effect.forEach` without a numeric `concurrency` option in a file that imports `effect`. */
import { findMembers, readArguments, readEffectNames } from './effect-source.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The tokens of the value of `concurrency` in an object literal at `range`, or undefined when the
 * object names no `concurrency`. A spread or shorthand gives an empty list.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number>, range: { end: number, start: number } }} input
 * @returns {readonly import('./lib/tokenize-source.mjs').Token[] | undefined}
 */
function readConcurrency({ code, partners, range }) {
  for (let index = range.start + 1; index < range.end - 1; index += 1) {
    if (code[index]?.value === '...') {
      return [];
    }

    if (code[index]?.value === 'concurrency') {
      let end = index + 2;

      while (end < range.end - 1 && code[end]?.value !== ',') {
        end = (partners.get(end) ?? end) + 1;
      }

      return code[index + 1]?.value === ':' ? code.slice(index + 2, end) : [];
    }

    index = Math.max(index, partners.get(index) ?? index);
  }
}

/**
 * Tell why the arguments of one `Effect.forEach` do not declare a numeric concurrency, or give an
 * empty string when they do or when the options are passed in a way a script cannot follow.
 * @param {{ args: readonly { end: number, start: number }[], code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number> }} input
 * @returns {string}
 */
function readProblem({ args, code, partners }) {
  const objects = args.filter((range) => code[range.start]?.value === '{').map((range) => readConcurrency({ code, partners, range }));
  const declared = objects.find((value) => value !== undefined);

  if (declared !== undefined) {
    return declared.some((token) => token.kind === 'string' || token.kind === 'template') ? 'a string such as `\'unbounded\'` is not a number' : '';
  }

  const last = args.at(-1);
  const callback = last !== undefined && code.slice(last.start, last.end).some((token) => token.value === '=>' || token.value === 'function');

  if (objects.length > 0) {
    return 'its options declare no `concurrency`';
  }

  return args.length < 3 && callback ? 'it passes no `concurrency` option' : '';
}

/**
 * The `Effect.forEach` calls of one source that declare no numeric concurrency.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const names = readEffectNames({ source });

  if (names === undefined) {
    return [];
  }

  const { code, partners } = source;

  return findMembers({ code, members: ['forEach'], module: 'Effect', names }).flatMap((index) => {
    const args = code[index + 1]?.value === '(' ? readArguments({ code, open: index + 1, partners }) : [];
    const problem = args.length > 0 ? readProblem({ args, code, partners }) : '';

    return problem === '' ? [] : [{ label: `\`Effect.forEach\`: ${problem}; pass \`{ concurrency: <number> }\``, offset: code[index - 2]?.start ?? 0 }];
  });
}

await runCheck({ inspect });
