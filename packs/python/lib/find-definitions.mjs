import { walkStatements } from './walk-statements.mjs';

/** @typedef {import('./read-statements.mjs').Statement} Statement */

/**
 * One decorator: its dotted name, such as `pytest.mark.skip`, and the index in `source.code`
 * of the `(` that calls it, or -1 when it is not called.
 * @typedef {{ readonly name: string, readonly open: number, readonly statement: Statement }} Decorator
 */

/**
 * One `def` or `class`. `name` indexes its name token in `source.code`, and `open` the `(` of
 * its parameters or bases, or -1. `owner` is the nearest `def` or `class` statement that holds
 * it, so a method's owner is its class.
 * @typedef {{ readonly decorators: readonly Decorator[], readonly kind: 'class' | 'def', readonly name: number, readonly open: number, readonly owner: Statement | undefined, readonly statement: Statement }} Definition
 */

/** @typedef {{ readonly source: import('./read-source.mjs').Source }} FindDefinitionsInput */

/**
 * Every `def` and `class` of a source, nested ones included, in source order.
 * @param {FindDefinitionsInput} input The source.
 * @returns {readonly Definition[]} The definitions.
 */
export function findDefinitions({ source }) {
  const { code, partners } = source;
  const found = [];

  walkStatements({
    statements: source.statements,
    visit: ({ ancestors, statement }) => {
      if (statement.keyword !== 'def' && statement.keyword !== 'class') {
        return;
      }

      const name = statement.from + (statement.isAsync ? 2 : 1);
      const typed = code[name + 1]?.value === '[' ? (partners.get(name + 1) ?? name) + 1 : name + 1;
      const open = code[typed]?.value === '(' ? typed : -1;
      const owner = ancestors.findLast((ancestor) => ancestor.keyword === 'def' || ancestor.keyword === 'class');
      const decorators = statement.decorators.map((decorator) => readDecorator({ code, decorator }));

      found.push({ decorators, kind: statement.keyword, name, open, owner, statement });
    },
  });

  return found;
}

/**
 * The dotted name of a decorator and the bracket that calls it.
 * @param {{ code: readonly import('./tokenize-source.mjs').Token[], decorator: Statement }} input
 * @returns {Decorator}
 */
function readDecorator({ code, decorator }) {
  const parts = [];
  let index = decorator.from + 1;

  while (index < decorator.to && (code[index]?.kind === 'name' || code[index]?.value === '.')) {
    parts.push(code[index]?.value ?? '');
    index += 1;
  }

  return { name: parts.join(''), open: code[index]?.value === '(' ? index : -1, statement: decorator };
}
