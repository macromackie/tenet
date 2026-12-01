/** Find each name that holds a `HashMap`, `BTreeMap`, `HashSet` or `BTreeSet` and does not end in a plural noun. */
import { listDeclarations, readType } from './declarations.mjs';
import { runCheck } from './lib/index.mjs';
import { isPlural, splitWords } from './words.mjs';

const COLLECTIONS = new Set(['BTreeMap', 'BTreeSet', 'HashMap', 'HashSet']);
const CONSTRUCTORS = new Set(['default', 'from', 'from_iter', 'new', 'with_capacity', 'with_hasher']);

/**
 * The segments of the path that the tokens start with, such as `HashMap` and `new` for
 * `std::collections::HashMap::new`, and the token after the path.
 * @param {{ tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {{ names: readonly string[], next: import('./lib/tokenize-source.mjs').Token | undefined }}
 */
function readPath({ tokens }) {
  let index = 0;
  const names = [tokens[0]?.value ?? ''];

  while (tokens[index + 1]?.value === '::' && tokens[index + 2]?.kind === 'identifier') {
    index += 2;
    names.push(tokens[index]?.value ?? '');
  }

  return { names, next: tokens[index + 1] };
}

/**
 * Tell whether a declaration holds one of the collections: by its type, by an initializer that
 * builds one, or by an initializer that collects into one.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], declaration: import('./declarations.mjs').Declaration }} input
 * @returns {boolean}
 */
function holdsCollection({ code, declaration }) {
  const typed = readPath({ tokens: readType({ code, declaration }) });
  const built = declaration.init === undefined ? [] : code.slice(declaration.init[0], declaration.init[1]);
  const start = readPath({ tokens: built });
  const collect = built.findIndex((token, index) => token.value === 'collect' && built[index + 1]?.value === '::' && built[index + 2]?.value === '<');
  const target = collect === -1 ? [] : readPath({ tokens: built.slice(collect + 3) }).names;
  const kinds = start.names.slice(-2);

  return (COLLECTIONS.has(typed.names.at(-1) ?? '') && (typed.next === undefined || typed.next.value === '<')) || (COLLECTIONS.has(kinds[0] ?? '') && kinds.length === 2 && CONSTRUCTORS.has(kinds[1] ?? '') && start.next?.value === '(') || COLLECTIONS.has(target.at(-1) ?? '');
}

/**
 * The names of one source that hold a collection and are not plural.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const declaration of listDeclarations({ source })) {
    const words = splitWords({ name: declaration.name });
    const counted = words.indexOf('by') > 0 ? words[words.indexOf('by') - 1] : words.at(-1);
    const named = declaration.kind !== 'item' || declaration.itemKind === 'const' || declaration.itemKind === 'static';

    if (named && declaration.kind !== 'generic' && counted !== undefined && !isPlural({ word: counted }) && holdsCollection({ code, declaration })) {
      violations.push({ label: `\`${declaration.name}\` holds a map or set; end its name with a plural noun of what it holds, such as \`prices_by_sku\``, offset: code[declaration.index]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
