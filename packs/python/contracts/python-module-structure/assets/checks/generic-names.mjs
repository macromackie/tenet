/** Find each module and declaration named with one generic word. */
import { findDefinitions, runCheck } from './lib/index.mjs';

const GENERIC_MODULES = new Set(['common', 'helpers', 'misc', 'utils']);
const GENERIC_NAMES = new Set(['common', 'data', 'helper', 'helpers', 'item', 'manager', 'misc', 'object', 'objects', 'stuff', 'thing', 'things', 'util', 'utils']);

/**
 * Tell whether a declared name is one generic word, ignoring case and outer underscores.
 * @param {{ name: string }} input
 * @returns {boolean}
 */
function isGeneric({ name }) {
  return GENERIC_NAMES.has(name.toLowerCase().replaceAll(/^_+|_+$/gu, ''));
}

/**
 * The generically named modules and declarations of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const parts = source.path.replace(/\.py$/u, '').split('/');
  const module = parts.at(-1) === '__init__' ? parts.at(-2) : parts.at(-1);
  const violations = [];

  if (GENERIC_MODULES.has(module ?? '')) {
    violations.push({ label: `the module \`${module}\` has a generic name; name the role it plays`, offset: 0 });
  }

  for (const definition of findDefinitions({ source })) {
    const name = code[definition.name];

    if (name !== undefined && isGeneric({ name: name.value })) {
      violations.push({ label: `\`${name.value}\` is one generic word; name what it is`, offset: name.start });
    }
  }

  for (const statement of source.statements) {
    const [name, next] = [code[statement.from], code[statement.from + 1]];

    if (statement.keyword === '' && name?.kind === 'name' && (next?.value === '=' || next?.value === ':') && isGeneric({ name: name.value })) {
      violations.push({ label: `\`${name.value}\` is one generic word; name what it is`, offset: name.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
