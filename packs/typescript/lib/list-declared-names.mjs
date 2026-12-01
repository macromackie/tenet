/** The names that a source declares, and the words they are made of. */
import { findFunctions } from './find-functions.mjs';

/**
 * One declared name. `kind` says what declares it, and `offset` is where the name starts.
 * @typedef {{ readonly kind: 'class' | 'function' | 'parameter' | 'type' | 'type-parameter' | 'variable', readonly name: string, readonly offset: number }} DeclaredName
 */

/** @typedef {import('./tokenize-source.mjs').Token} Token */

const BINDING_BEFORE = new Set(['(', ',', '...', ':', '[', '{']);
const BINDING_AFTER = new Set([')', ',', '=', ']', '}']);
const TYPE_PARAMETER_AFTER = new Set([',', '=', '>', 'extends']);
const ACCESSORS = new Set(['get', 'set']);
const KEYWORDS = new Set(['async', 'await', 'case', 'default', 'delete', 'do', 'else', 'export', 'extends', 'function', 'in', 'instanceof', 'new', 'of', 'return', 'typeof', 'void', 'yield']);

/**
 * The words of a name in any case style, lower-cased: `readHttpStatus`, `read_http_status` and
 * `READ_HTTP_STATUS` all give `read`, `http`, `status`. Digits stay with the word before them.
 * @param {{ name: string }} input
 * @returns {readonly string[]}
 */
export function splitWords({ name }) {
  return name
    .replaceAll(/[#$]/gu, '')
    .replaceAll(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .replaceAll(/([A-Z]+)([A-Z][a-z])/gu, '$1 $2')
    .split(/[\s_-]+/u)
    .filter((word) => word !== '')
    .map((word) => word.toLowerCase());
}

/**
 * The name token of a found function: the declared name of `function name()`, a method's name,
 * or the variable or property that an arrow or function expression is bound to. Undefined for
 * an anonymous function. `accessor` is true for `get name()` and `set name()`.
 * @param {{ code: readonly Token[], found: import('./find-functions.mjs').FoundFunction }} input
 * @returns {{ accessor: boolean, token: Token } | undefined}
 */
export function readFunctionName({ code, found }) {
  const named = code[found.name];

  if (found.name !== found.open && named !== undefined && !KEYWORDS.has(named.value)) {
    const before = code[found.name - 1]?.value ?? '';

    return { accessor: ACCESSORS.has(before) && code[found.name - 2]?.value !== '.', token: named };
  }

  let at = found.open - 1;

  while (['*', 'async', 'function'].includes(code[at]?.value ?? '')) {
    at -= 1;
  }

  const bound = ['=', ':'].includes(code[at]?.value ?? '') && code[at - 1]?.kind === 'identifier';

  return bound ? { accessor: false, token: code[at - 1] } : undefined;
}

/**
 * Every name the source declares: variables and destructured bindings, function and class
 * names, parameters, `catch` bindings, type, interface and enum names, and type parameters.
 * Imports are left out, because the module that exports a name owns it.
 * @param {{ source: import('./read-source.mjs').Source }} input
 * @returns {readonly DeclaredName[]}
 */
export function listDeclaredNames({ source }) {
  const { code, partners } = source;
  const names = [];

  for (const [index, token] of code.entries()) {
    const member = code[index - 1]?.value === '.';

    if (['const', 'let', 'var'].includes(token.value) && !member) {
      names.push(...readBindings({ at: index + 1, code, kind: 'variable', partners }));
    } else if ((token.value === 'function' || token.value === 'class') && code[index + 1]?.kind === 'identifier' && !member) {
      names.push(toName({ kind: token.value, token: code[index + 1] }));
    } else if (token.value === 'catch' && code[index + 1]?.value === '(') {
      names.push(...readBindings({ at: index + 2, code, kind: 'variable', partners }));
    }
  }

  for (const found of findFunctions({ source })) {
    names.push(...readParameters({ code, found, partners }));
  }

  names.push(...readTypeNames({ tokens: source.tokens.filter((token) => token.kind !== 'comment') }));

  return names.toSorted((left, right) => left.offset - right.offset);
}

/**
 * @param {{ kind: DeclaredName['kind'], token: Token }} input
 * @returns {DeclaredName}
 */
function toName({ kind, token }) {
  return { kind, name: token.value, offset: token.start };
}

/**
 * The names bound by one binding at `at`: an identifier, or every name in an object or array
 * pattern.
 * @param {{ at: number, code: readonly Token[], kind: DeclaredName['kind'], partners: ReadonlyMap<number, number> }} input
 * @returns {readonly DeclaredName[]}
 */
function readBindings({ at, code, kind, partners }) {
  const first = code[at];

  if (first?.kind === 'identifier') {
    return [toName({ kind, token: first })];
  }

  if (first?.value !== '{' && first?.value !== '[') {
    return [];
  }

  const names = [];

  for (let index = at + 1; index < (partners.get(at) ?? at); index += 1) {
    const token = code[index];
    const isBinding = token?.kind === 'identifier' && BINDING_BEFORE.has(code[index - 1]?.value ?? '') && BINDING_AFTER.has(code[index + 1]?.value ?? '');

    if (isBinding) {
      names.push(toName({ kind, token }));
    }
  }

  return names;
}

/**
 * The parameter names of one function.
 * @param {{ code: readonly Token[], found: import('./find-functions.mjs').FoundFunction, partners: ReadonlyMap<number, number> }} input
 * @returns {readonly DeclaredName[]}
 */
function readParameters({ code, found, partners }) {
  if (found.open === found.close) {
    return [toName({ kind: 'parameter', token: code[found.open] })];
  }

  const names = [];
  let start = found.open + 1;

  for (let index = start; index <= found.close; index += 1) {
    if (index === found.close || code[index]?.value === ',') {
      const at = code[start]?.value === '...' ? start + 1 : start;

      names.push(...readBindings({ at, code, kind: 'parameter', partners }));
      start = index + 1;
    } else {
      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return names;
}

/**
 * Type, interface and enum names, and type parameters, read from the tokens with their types.
 * @param {{ tokens: readonly Token[] }} input
 * @returns {readonly DeclaredName[]}
 */
function readTypeNames({ tokens }) {
  const names = [];

  for (const [index, token] of tokens.entries()) {
    const next = tokens[index + 1];
    const declares = ['enum', 'interface', 'type'].includes(token.value) && next?.kind === 'identifier' && tokens[index - 1]?.value !== '.';

    if (declares && (token.value !== 'type' || ['<', '='].includes(tokens[index + 2]?.value ?? ''))) {
      names.push(toName({ kind: 'type', token: next }));
    }

    if (token.value === '<' && token.blank && opensTypeParameters({ index, tokens })) {
      names.push(...readTypeParameters({ index, tokens }));
    }
  }

  return names;
}

/**
 * Tell whether the blank `<` at `index` opens the type parameters of a declaration or an arrow,
 * rather than type arguments.
 * @param {{ index: number, tokens: readonly Token[] }} input
 * @returns {boolean}
 */
function opensTypeParameters({ index, tokens }) {
  const before = tokens[index - 1];
  const declarer = tokens[index - 2]?.value ?? '';

  if (before?.kind === 'identifier' && ['class', 'function', 'interface', 'type'].includes(declarer)) {
    return true;
  }

  return ['(', ',', '=', ':', 'async'].includes(before?.value ?? '') && before?.kind !== 'string';
}

/**
 * The names between the `<` at `index` and its `>`, at depth one.
 * @param {{ index: number, tokens: readonly Token[] }} input
 * @returns {readonly DeclaredName[]}
 */
function readTypeParameters({ index, tokens }) {
  const names = [];
  let depth = 0;

  for (let at = index; at < tokens.length; at += 1) {
    const value = tokens[at]?.value ?? '';

    depth += ['<', '(', '[', '{'].includes(value) ? 1 : 0;
    depth -= ['>', ')', ']', '}'].includes(value) ? 1 : 0;
    depth -= value === '>>' ? 2 : 0;

    if (depth <= 0) {
      return names;
    }

    const token = tokens[at];
    const isName = depth === 1 && token?.kind === 'identifier' && ['<', ','].includes(tokens[at - 1]?.value ?? '');

    if (isName && TYPE_PARAMETER_AFTER.has(tokens[at + 1]?.value ?? '')) {
      names.push(toName({ kind: 'type-parameter', token }));
    }
  }

  return names;
}
