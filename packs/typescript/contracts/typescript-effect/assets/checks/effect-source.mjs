/** What the checks of this contract share: which names a file binds from `effect`, and the arguments of a call. */

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

/**
 * The names a file binds from `effect`, by module. `import { Option as O } from 'effect'` and
 * `import * as Option from 'effect/Option'` both bind `Option`. A file that does not import `effect`
 * gives `undefined`, and these clauses do not apply to it.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {ReadonlyMap<string, ReadonlySet<string>> | undefined} The local names bound to each module, such as `Effect`.
 */
export function readEffectNames({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const modules = new Map();
  let imported = false;

  for (const [index, token] of tokens.entries()) {
    const opens = token.value === 'import' && !['(', '.'].includes(tokens[index + 1]?.value ?? '');
    const from = opens ? tokens.findIndex((other, at) => at > index && other.kind === 'string' && (tokens[at - 1]?.value === 'from' || at === index + 1)) : -1;
    const specifier = tokens[from]?.value.slice(1, -1) ?? '';
    const root = specifier === 'effect';

    if (from === -1 || !(root || specifier.startsWith('effect/'))) {
      continue;
    }

    imported = true;

    const own = tokens.slice(index + 1, from);

    for (const [at, name] of own.entries()) {
      const named = own.slice(0, at).some((other) => other.value === '{') && !own.slice(0, at).some((other) => other.value === '}');
      const alias = own[at - 1]?.value === 'as';
      const bound = name.kind === 'identifier' && !['as', 'from', 'type'].includes(name.value);
      const exported = alias ? own[at - 2]?.value : name.value;

      if (!bound || (alias ? false : own[at + 1]?.value === 'as')) {
        continue;
      }

      const module = root ? (named ? exported : undefined) : specifier.slice('effect/'.length).split('/')[0];

      if (module !== undefined && (root || !named)) {
        modules.set(module, new Set([...(modules.get(module) ?? []), name.value]));
      }
    }
  }

  return imported ? modules : undefined;
}

/**
 * The indexes in `code` of each `Local.member` access, such as `Effect.ignore`, where `Local` is a
 * name the file binds from `effect/<module>`. Each index points at the member token.
 * @param {{ code: readonly Token[], members: readonly string[], module: string, names: ReadonlyMap<string, ReadonlySet<string>> }} input
 * @returns {readonly number[]}
 */
export function findMembers({ code, members, module, names }) {
  const locals = names.get(module) ?? new Set();

  return code.flatMap((token, index) => {
    const access = locals.has(code[index - 2]?.value ?? '') && code[index - 1]?.value === '.' && code[index - 3]?.value !== '.';

    return access && members.includes(token.value) ? [index] : [];
  });
}

/**
 * The arguments of the call whose `(` is at `open`, each as a half-open range of indexes in `code`.
 * @param {{ code: readonly Token[], open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {readonly { end: number, start: number }[]}
 */
export function readArguments({ code, open, partners }) {
  const close = partners.get(open) ?? open;
  const found = [];
  let start = open + 1;

  for (let index = open + 1; index < close; index += 1) {
    if (code[index]?.value === ',') {
      found.push({ end: index, start });
      start = index + 1;
    } else {
      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return start < close ? [...found, { end: close, start }] : found;
}
