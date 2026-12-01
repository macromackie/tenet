/**
 * The names that a source declares, shared by the checks of this contract: functions, classes,
 * parameters, type parameters, and the variables and fields that an assignment, a loop, a
 * `with`, an `except`, a walrus, a lambda or a comprehension binds. Imports declare nothing here.
 */
import { findDefinitions, walkStatements } from './lib/index.mjs';

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */
/** @typedef {import('./lib/read-statements.mjs').Statement} Statement */

/**
 * One declared name. `annotation` and `value` hold the tokens of its annotation and of the value
 * it is assigned or defaults to, `returns` those of a function's return annotation, and
 * `scope` is the nearest `def` that holds the declaration.
 * @typedef {{ readonly annotation: readonly Token[], readonly decorators: readonly string[], readonly kind: 'class' | 'field' | 'function' | 'parameter' | 'type-parameter' | 'variable', readonly name: string, readonly offset: number, readonly returns: readonly Token[], readonly scope: Statement | undefined, readonly value: readonly Token[] }} Declaration
 */

const OPENERS = new Set(['(', '[', '{']);
const TUPLE_PARTS = new Set(['(', ')', ',', '*', '[', ']']);

/**
 * The index of the first token in a range, outside brackets, for which `test` holds, or -1.
 * @param {{ code: readonly Token[], from: number, partners: ReadonlyMap<number, number>, test: (token: Token) => boolean, to: number }} input
 * @returns {number}
 */
function findOutside({ code, from, partners, test, to }) {
  for (let index = from; index < to; index += 1) {
    const token = code[index];

    if (token?.kind === 'operator' && OPENERS.has(token.value)) {
      index = partners.get(index) ?? to;
    } else if (token !== undefined && test(token)) {
      return index;
    }
  }

  return -1;
}

/**
 * The names bound by a target range, such as `a, (b, *c)`: names that are not attribute or
 * subscript bases and not attributes.
 * @param {{ code: readonly Token[], from: number, to: number }} input
 * @returns {readonly Token[]}
 */
function readTargetNames({ code, from, to }) {
  return code.slice(from, to).filter((token, offset) => {
    const before = code[from + offset - 1]?.value;
    const after = code[from + offset + 1]?.value;

    return token.kind === 'name' && before !== '.' && !['.', '(', '['].includes(after ?? '');
  });
}

/**
 * The comma-separated parts inside a bracket as index ranges; a comma inside a `lambda`'s
 * parameters does not split.
 * @param {{ code: readonly Token[], open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {readonly { from: number, to: number }[]}
 */
function splitParameters({ code, open, partners }) {
  const close = partners.get(open) ?? open;
  const parts = [];
  let lambdas = 0;
  let start = open + 1;

  for (let index = open + 1; index <= close; index += 1) {
    const token = code[index];

    if (index < close && token?.kind === 'operator' && OPENERS.has(token.value)) {
      index = partners.get(index) ?? close;
    } else if (token?.kind === 'name' && token.value === 'lambda') {
      lambdas += 1;
    } else if (token?.value === ':' && lambdas > 0) {
      lambdas -= 1;
    } else if ((index === close || token?.value === ',') && lambdas === 0) {
      if (index > start) {
        parts.push({ from: start, to: index });
      }

      start = index + 1;
    }
  }

  return parts;
}

/**
 * One parameter or type parameter in a range: its name, annotation or bound, and default.
 * @param {{ code: readonly Token[], from: number, partners: ReadonlyMap<number, number>, to: number }} input
 * @returns {{ annotation: readonly Token[], name: Token, value: readonly Token[] } | undefined}
 */
function readParameter({ code, from, partners, to }) {
  let index = from;

  while (code[index]?.value === '*' || code[index]?.value === '**') {
    index += 1;
  }

  const name = code[index];

  if (name === undefined || name.kind !== 'name' || index >= to) {
    return undefined;
  }

  const equals = findOutside({ code, from: index + 1, partners, test: (token) => token.value === '=', to });
  const end = equals === -1 ? to : equals;
  const annotation = code[index + 1]?.value === ':' ? code.slice(index + 2, end) : [];

  return { annotation, name, value: equals === -1 ? [] : code.slice(equals + 1, to) };
}

/**
 * The declarations of one source, in source order of their statements.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly Declaration[]}
 */
export function readDeclarations({ source }) {
  const { code, partners } = source;
  const definitions = new Map(findDefinitions({ source }).map((definition) => [definition.statement, definition]));
  /** @type {Declaration[]} */
  const found = [];

  /** @param {Partial<Declaration> & { name: Token, kind: Declaration['kind'], scope: Statement | undefined }} input */
  const declare = ({ annotation = [], decorators = [], kind, name, returns = [], scope, value = [] }) => {
    found.push({ annotation, decorators, kind, name: name.value, offset: name.start, returns, scope, value });
  };

  walkStatements({
    statements: source.statements,
    visit: ({ ancestors, statement }) => {
      const owner = ancestors.findLast((ancestor) => ancestor.keyword === 'def' || ancestor.keyword === 'class');
      const scope = ancestors.findLast((ancestor) => ancestor.keyword === 'def');
      const isHead = (index) => statement.keyword === 'for' && index === statement.from + (statement.isAsync ? 1 : 0);

      if (statement.keyword === 'def' || statement.keyword === 'class') {
        const definition = definitions.get(statement);
        const name = code[definition?.name ?? 0];

        if (definition === undefined || name === undefined) {
          return;
        }

        const close = definition.open === -1 ? definition.name : (partners.get(definition.open) ?? definition.open);
        const arrow = code[close + 1]?.value === '->' ? close + 2 : statement.to;

        declare({ decorators: definition.decorators.map((decorator) => decorator.name), kind: statement.keyword === 'def' ? 'function' : 'class', name, returns: code.slice(arrow, statement.to), scope });

        if (code[definition.name + 1]?.value === '[') {
          for (const part of splitParameters({ code, open: definition.name + 1, partners })) {
            const parameter = readParameter({ code, from: part.from, partners, to: part.to });

            if (parameter !== undefined) {
              declare({ ...parameter, kind: 'type-parameter', scope: statement.keyword === 'def' ? statement : scope });
            }
          }
        }

        if (statement.keyword === 'def' && definition.open !== -1) {
          for (const part of splitParameters({ code, open: definition.open, partners })) {
            const parameter = readParameter({ code, from: part.from, partners, to: part.to });

            if (parameter !== undefined) {
              declare({ ...parameter, kind: 'parameter', scope: statement });
            }
          }
        }
      }

      if (statement.keyword === 'import' || statement.keyword === 'from' || statement.keyword === '@') {
        return;
      }

      if (statement.keyword === 'for') {
        const head = statement.from + (statement.isAsync ? 1 : 0);
        const inside = findOutside({ code, from: head + 1, partners, test: (token) => token.kind === 'name' && token.value === 'in', to: statement.to });

        for (const name of readTargetNames({ code, from: head + 1, to: inside === -1 ? head + 1 : inside })) {
          declare({ kind: 'variable', name, scope });
        }
      }

      for (let index = statement.from; index < statement.to; index += 1) {
        const token = code[index];

        if (token?.kind === 'name' && token.value === 'as' && (statement.keyword === 'with' || statement.keyword === 'except')) {
          const next = code[index + 1];
          const names = next?.value === '(' ? readTargetNames({ code, from: index + 2, to: partners.get(index + 1) ?? index + 2 }) : next?.kind === 'name' ? [next] : [];

          for (const name of names) {
            declare({ kind: 'variable', name, scope });
          }
        } else if (token?.value === ':=' && code[index - 1]?.kind === 'name') {
          declare({ kind: 'variable', name: code[index - 1], scope });
        } else if (token?.kind === 'name' && token.value === 'lambda') {
          const colon = findOutside({ code, from: index + 1, partners, test: (found) => found.value === ':', to: statement.to });
          const end = colon === -1 ? index + 1 : colon;
          let start = index + 1;

          for (let cursor = index + 1; cursor <= end; cursor += 1) {
            const isOpen = code[cursor]?.kind === 'operator' && OPENERS.has(code[cursor]?.value ?? '');

            if (cursor === end || (code[cursor]?.value === ',' && !isOpen)) {
              const parameter = readParameter({ code, from: start, partners, to: cursor });

              if (parameter !== undefined) {
                declare({ ...parameter, kind: 'parameter', scope });
              }

              start = cursor + 1;
            } else if (isOpen) {
              cursor = partners.get(cursor) ?? cursor;
            }
          }
        } else if (token?.kind === 'name' && token.value === 'for' && !isHead(index)) {
          const inside = findOutside({ code, from: index + 1, partners, test: (found) => found.kind === 'name' && found.value === 'in', to: statement.to });

          for (const name of readTargetNames({ code, from: index + 1, to: inside === -1 ? index + 1 : inside })) {
            declare({ kind: 'variable', name, scope });
          }
        }
      }

      if (statement.keyword === '' && !statement.compound) {
        const kind = owner?.keyword === 'class' ? 'field' : 'variable';
        const equals = [];

        for (let index = statement.from; index < statement.to; index += 1) {
          if (code[index]?.kind === 'operator' && OPENERS.has(code[index]?.value ?? '')) {
            index = partners.get(index) ?? statement.to;
          } else if (code[index]?.value === '=') {
            equals.push(index);
          }
        }

        const bounds = [statement.from - 1, ...equals, statement.to];
        const segments = bounds.slice(0, -1).map((bound, index) => ({ from: bound + 1, to: bounds[index + 1] ?? statement.to }));
        const value = equals.length > 0 ? code.slice((equals.at(-1) ?? 0) + 1, statement.to) : [];
        const targets = equals.length > 0 ? segments.slice(0, -1) : segments;

        for (const [position, segment] of targets.entries()) {
          const tokens = code.slice(segment.from, segment.to);
          const isAttribute = (tokens[0]?.value === 'self' || tokens[0]?.value === 'cls') && tokens[1]?.value === '.' && tokens[2]?.kind === 'name';
          const head = isAttribute ? 2 : 0;
          const name = tokens[head];
          const isAnnotated = name?.kind === 'name' && tokens[head + 1]?.value === ':' && position === 0;
          const isSimple = name?.kind === 'name' && (isAnnotated || (equals.length > 0 && tokens.length === head + 1));

          if (isSimple && name !== undefined) {
            declare({ annotation: isAnnotated ? tokens.slice(head + 2) : [], kind: isAttribute ? 'field' : kind, name, scope, value });
          } else if (equals.length > 0 && tokens.length > 1 && !isAttribute && tokens.every((token) => token.kind === 'name' || TUPLE_PARTS.has(token.value)) && tokens.every((token, index) => token.kind !== 'name' || tokens[index + 1]?.kind !== 'name')) {
            for (const target of readTargetNames({ code, from: segment.from, to: segment.to })) {
              declare({ kind, name: target, scope });
            }
          }
        }
      }
    },
  });

  return found;
}
