/**
 * Read the statements of a Python token list by its indentation, without a full parse. Each
 * statement knows its tokens, its body and the clauses that continue it, so a check can walk
 * blocks the way the interpreter runs them.
 */
import { SourceError } from './tokenize-source.mjs';

/**
 * One statement. `from` and `to` index `source.code` and bound its own tokens: a simple
 * statement whole, a compound statement's header without its colon. `keyword` is the word that
 * names it (`if`, `def`, `return`, `@` for a decorator), or `''` for an expression or assignment.
 * `branches` holds the `elif`, `else`, `except` and `finally` clauses of a compound head, and
 * `decorators` the decorators of a `def` or `class`. `line` is the first line of the statement
 * and `endLine` the last line of everything it holds.
 * @typedef {{ body: Statement[], readonly branches: Statement[], readonly compound: boolean, decorators: readonly Statement[], endLine: number, readonly from: number, head: Statement | undefined, readonly isAsync: boolean, readonly keyword: string, readonly line: number, parent: Statement | undefined, readonly to: number }} Statement
 */

/** @typedef {{ readonly code: readonly import('./tokenize-source.mjs').Token[], readonly partners: ReadonlyMap<number, number> }} ReadStatementsInput */

const COMPOUND = new Set(['class', 'def', 'elif', 'else', 'except', 'finally', 'for', 'if', 'try', 'while', 'with']);
const SIMPLE = new Set(['assert', 'break', 'continue', 'del', 'from', 'global', 'import', 'nonlocal', 'pass', 'raise', 'return']);
const CONTINUES = new Map([
  ['elif', new Set(['elif', 'if'])],
  ['else', new Set(['elif', 'for', 'if', 'try', 'while', 'except'])],
  ['except', new Set(['except', 'try'])],
  ['finally', new Set(['else', 'except', 'try'])],
]);
const NOT_MATCH_SUBJECT = new Set([')', ',', '.', ':', '=']);

/**
 * @typedef {{ readonly code: readonly import('./tokenize-source.mjs').Token[], index: number, readonly partners: ReadonlyMap<number, number> }} ReadState
 */

/**
 * The top-level statements of a module.
 * @param {ReadStatementsInput} input The code tokens (no comments) and their bracket pairs.
 * @returns {readonly Statement[]} The statements in source order.
 */
export function readStatements({ code, partners }) {
  return readBlock({ parent: undefined, state: { code, index: 0, partners }, untilDedent: false });
}

/**
 * Read statements until the block ends at a dedent or at the end of the tokens.
 * @param {{ parent: Statement | undefined, state: ReadState, untilDedent: boolean }} input
 * @returns {Statement[]}
 */
function readBlock({ parent, state, untilDedent }) {
  /** @type {Statement[]} */
  const block = [];
  /** @type {Statement[]} */
  const decorators = [];

  while (state.index < state.code.length) {
    const token = state.code[state.index];

    state.index += token?.kind === 'newline' || token?.kind === 'indent' || token?.kind === 'dedent' ? 1 : 0;

    if (token?.kind === 'dedent' && untilDedent) {
      return block;
    }

    if (token?.kind !== 'newline' && token?.kind !== 'indent' && token?.kind !== 'dedent') {
      for (const statement of readLine({ parent, state })) {
        attach({ block, decorators, statement });
      }
    }
  }

  return block;
}

/**
 * Place a statement in its block: a continuing clause joins its head, a decorator waits for
 * its definition, and anything else is the next statement of the block.
 * @param {{ block: Statement[], decorators: Statement[], statement: Statement }} input
 */
function attach({ block, decorators, statement }) {
  const previous = block.at(-1);
  const heads = CONTINUES.get(statement.keyword);
  const last = previous?.branches.at(-1) ?? previous;

  if (heads !== undefined && previous !== undefined && heads.has(last?.keyword ?? '')) {
    statement.head = previous;
    previous.branches.push(statement);
    previous.endLine = statement.endLine;

    return;
  }

  if (statement.keyword === '@') {
    decorators.push(statement);

    return;
  }

  statement.decorators = decorators.splice(0);
  block.push(statement);
}

/**
 * Read one logical line: a compound header with its body, or simple statements split at `;`.
 * @param {{ parent: Statement | undefined, state: ReadState }} input
 * @returns {readonly Statement[]}
 */
function readLine({ parent, state }) {
  const { code } = state;
  const from = state.index;
  let to = from;

  while (to < code.length && code[to]?.kind !== 'newline') {
    to += 1;
  }

  state.index = to + 1;

  if (!isHeader({ code, from, parent, to })) {
    return splitSimple({ code, from, parent, partners: state.partners, to });
  }

  const colon = findColon({ code, from, partners: state.partners, to });
  const statement = makeStatement({ code, compound: true, from, parent, to: colon });

  if (colon + 1 < to) {
    statement.body = [...splitSimple({ code, from: colon + 1, parent: statement, partners: state.partners, to })];
  } else if (code[state.index]?.kind === 'indent') {
    state.index += 1;
    statement.body = readBlock({ parent: statement, state, untilDedent: true });
  }

  statement.endLine = Math.max(statement.endLine, statement.body.at(-1)?.endLine ?? 0);

  return [statement];
}

/**
 * Tell whether the logical line from `from` to `to` opens with a compound statement header.
 * @param {{ code: readonly import('./tokenize-source.mjs').Token[], from: number, parent: Statement | undefined, to: number }} input
 * @returns {boolean}
 */
function isHeader({ code, from, parent, to }) {
  const first = code[from];
  const word = first?.kind === 'name' ? first.value : '';
  const next = code[from + 1]?.value ?? '';

  if (COMPOUND.has(word) || (word === 'async' && ['def', 'for', 'with'].includes(next))) {
    return true;
  }

  if (word === 'match') {
    return code[to - 1]?.value === ':' && to - from > 2 && !NOT_MATCH_SUBJECT.has(next);
  }

  return word === 'case' && parent?.keyword === 'match';
}

/**
 * The index of the colon that ends a compound header: the first one outside brackets that
 * does not belong to a `lambda`.
 * @param {{ code: readonly import('./tokenize-source.mjs').Token[], from: number, partners: ReadonlyMap<number, number>, to: number }} input
 * @returns {number}
 */
function findColon({ code, from, partners, to }) {
  let lambdas = 0;

  for (let index = from; index < to; index += 1) {
    const token = code[index];

    if (token?.kind === 'operator' && ['(', '[', '{'].includes(token.value)) {
      index = partners.get(index) ?? to;
    } else if (token?.kind === 'name' && token.value === 'lambda') {
      lambdas += 1;
    } else if (token?.value === ':' && lambdas > 0) {
      lambdas -= 1;
    } else if (token?.value === ':') {
      return index;
    }
  }

  throw new SourceError({ message: 'a compound statement header has no colon', offset: code[from]?.start ?? 0 });
}

/**
 * Split the tokens from `from` to `to` into simple statements at each `;` outside brackets.
 * @param {{ code: readonly import('./tokenize-source.mjs').Token[], from: number, parent: Statement | undefined, partners: ReadonlyMap<number, number>, to: number }} input
 * @returns {readonly Statement[]}
 */
function splitSimple({ code, from, parent, partners, to }) {
  const statements = [];
  let start = from;

  for (let index = from; index <= to; index += 1) {
    const token = code[index];

    if (index < to && token?.kind === 'operator' && ['(', '[', '{'].includes(token.value)) {
      index = partners.get(index) ?? to;
    } else if (index === to || token?.value === ';') {
      if (index > start) {
        statements.push(makeStatement({ code, compound: false, from: start, parent, to: index }));
      }

      start = index + 1;
    }
  }

  return statements;
}

/**
 * Make one statement from its tokens.
 * @param {{ code: readonly import('./tokenize-source.mjs').Token[], compound: boolean, from: number, parent: Statement | undefined, to: number }} input
 * @returns {Statement}
 */
function makeStatement({ code, compound, from, parent, to }) {
  const first = code[from];
  const isAsync = compound && first?.value === 'async';
  const word = isAsync ? (code[from + 1]?.value ?? '') : (first?.value ?? '');
  const named = first?.kind === 'name' && (compound || SIMPLE.has(word));
  const keyword = first?.value === '@' ? '@' : (named ? word : '');
  const line = first?.line ?? 1;
  const endLine = code[Math.max(from, to - 1)]?.endLine ?? line;

  return { body: [], branches: [], compound, decorators: [], endLine, from, head: undefined, isAsync, keyword, line, parent, to };
}
