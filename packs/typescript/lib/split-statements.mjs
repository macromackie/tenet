/**
 * Split a run of code tokens into statements. It knows blocks, control statements, function and
 * class declarations, `case` labels and the line breaks where JavaScript inserts a semicolon. It
 * does not parse expressions: brackets are jumped over by their partners.
 */

/**
 * One statement: token indexes into `code`, `end` exclusive. `bodies` are the token ranges of
 * the statements it holds, such as the blocks of an `if` and its `else`, so a caller can walk
 * nested statements. A function or class body is not one of them.
 * @typedef {{ readonly bodies: readonly { end: number, start: number }[], readonly end: number, readonly start: number }} Statement
 */

/**
 * @typedef {{ readonly code: readonly import('./tokenize-source.mjs').Token[], readonly end: number, readonly partners: ReadonlyMap<number, number>, readonly start: number, readonly text: string }} SplitStatementsInput
 */

const NO_END = new Set(['await', 'case', 'delete', 'else', 'extends', 'in', 'instanceof', 'new', 'typeof', 'void']);
const NO_START = new Set(['as', 'in', 'instanceof', 'of', 'satisfies']);
const END_PUNCTUATORS = new Set([')', '++', '--', '/>', ']', '}']);
const START_PUNCTUATORS = new Set(['!', '++', '--', '@', '{', '~']);
const LOOPS = new Set(['for', 'while', 'with']);
const DECLARATIONS = new Set(['class', 'function']);

/**
 * The statements in `[start, end)` of `code`, in order.
 * @param {SplitStatementsInput} input
 * @returns {readonly Statement[]}
 */
export function splitStatements({ code, end, partners, start, text }) {
  const statements = [];
  const context = { code, end, partners, text };
  let index = start;

  while (index < end) {
    index = skipLabels({ context, index });

    if (index >= end) {
      break;
    }

    const statement = readStatement({ context, index });

    statements.push(statement);
    index = statement.end;
  }

  return statements;
}

/**
 * Tell whether JavaScript ends a statement between two adjacent code tokens: a line break lies
 * between them, the first can end an expression and the second can start a statement.
 * @param {{ next: import('./tokenize-source.mjs').Token | undefined, previous: import('./tokenize-source.mjs').Token | undefined, text: string }} input
 * @returns {boolean}
 */
export function breaksStatement({ next, previous, text }) {
  if (next === undefined || previous === undefined || !text.slice(previous.end, next.start).includes('\n')) {
    return false;
  }

  const words = ['identifier', 'number', 'regex', 'string'];
  const ends = words.includes(previous.kind)
    ? !NO_END.has(previous.value)
    : END_PUNCTUATORS.has(previous.value) || (previous.kind === 'template' && previous.value.endsWith('`'));
  const starts = words.includes(next.kind) ? !NO_START.has(next.value) : next.kind === 'punctuator' && START_PUNCTUATORS.has(next.value);

  return ends && starts;
}

/**
 * Skip `case ...:`, `default:` and `label:` prefixes at a statement start.
 * @param {{ context: Omit<SplitStatementsInput, 'start'>, index: number }} input
 * @returns {number}
 */
function skipLabels({ context, index }) {
  const { code, end, partners } = context;
  let at = index;

  for (;;) {
    const token = code[at];

    if (token?.value === 'case') {
      at = scanTo({ context, from: at + 1, values: [':'] }) + 1;
    } else if (token?.value === 'default' && code[at + 1]?.value === ':') {
      at += 2;
    } else if (token?.kind === 'identifier' && code[at + 1]?.value === ':' && !partners.has(at + 1) && at + 1 < end) {
      at += 2;
    } else {
      return at;
    }
  }
}

/**
 * The index of the first token in `values` at bracket depth zero from `from`, or the range end.
 * @param {{ context: Omit<SplitStatementsInput, 'start'>, from: number, values: readonly string[] }} input
 * @returns {number}
 */
function scanTo({ context, from, values }) {
  const { code, end, partners } = context;
  let at = from;

  while (at < end && !values.includes(code[at]?.value ?? '')) {
    at = opens({ code, index: at }) ? (partners.get(at) ?? at) + 1 : at + 1;
  }

  return at;
}

/**
 * Tell whether the token at `index` opens a bracket pair.
 * @param {{ code: readonly import('./tokenize-source.mjs').Token[], index: number }} input
 * @returns {boolean}
 */
function opens({ code, index }) {
  const token = code[index];

  return ['(', '[', '{'].includes(token?.value ?? '') || (token?.kind === 'template' && token.value.endsWith('${'));
}

/**
 * Read the statement that starts at `index`.
 * @param {{ context: Omit<SplitStatementsInput, 'start'>, index: number }} input
 * @returns {Statement}
 */
function readStatement({ context, index }) {
  const { code, partners } = context;
  const head = code[index]?.value ?? '';

  if (head === '{') {
    const close = partners.get(index) ?? index;

    return { bodies: [{ end: close, start: index + 1 }], end: close + 1, start: index };
  }

  if (head === 'if') {
    return readIf({ context, index });
  }

  if (LOOPS.has(head) && code[index + 1]?.value !== '.') {
    const paren = code[index + 1]?.value === 'await' ? index + 2 : index + 1;
    const body = readBody({ context, index: (partners.get(paren) ?? paren) + 1 });

    return { bodies: [body], end: body.after, start: index };
  }

  if (head === 'do') {
    const body = readBody({ context, index: index + 1 });
    const close = partners.get(body.after + 1) ?? body.after + 1;
    const end = code[close + 1]?.value === ';' ? close + 2 : close + 1;

    return { bodies: [body], end, start: index };
  }

  if (head === 'switch' || head === 'try') {
    return readBlocks({ context, index });
  }

  return readDeclaration({ context, index }) ?? readSimple({ context, index });
}

/**
 * Read an `if` statement with its `else` branches.
 * @param {{ context: Omit<SplitStatementsInput, 'start'>, index: number }} input
 * @returns {Statement}
 */
function readIf({ context, index }) {
  const { code, partners } = context;
  const bodies = [readBody({ context, index: (partners.get(index + 1) ?? index + 1) + 1 })];
  let after = bodies[0]?.after ?? index + 1;

  if (code[after]?.value === 'else') {
    const otherwise = readBody({ context, index: after + 1 });

    bodies.push(otherwise);
    after = otherwise.after;
  }

  return { bodies, end: after, start: index };
}

/**
 * Read a `switch`, or a `try` with its `catch` and `finally` blocks.
 * @param {{ context: Omit<SplitStatementsInput, 'start'>, index: number }} input
 * @returns {Statement}
 */
function readBlocks({ context, index }) {
  const { code, partners } = context;
  const bodies = [];
  let at = index + 1;

  for (;;) {
    if (code[at]?.value === '(') {
      at = (partners.get(at) ?? at) + 1;
    }

    if (code[at]?.value !== '{') {
      return { bodies, end: at, start: index };
    }

    const close = partners.get(at) ?? at;

    bodies.push({ end: close, start: at + 1 });
    at = close + 1;

    if (code[at]?.value === 'catch' || code[at]?.value === 'finally') {
      at += 1;
    } else {
      return { bodies, end: at, start: index };
    }
  }
}

/**
 * Read the body of a control statement: a block, or one statement without braces.
 * @param {{ context: Omit<SplitStatementsInput, 'start'>, index: number }} input
 * @returns {{ after: number, end: number, start: number }}
 */
function readBody({ context, index }) {
  if (context.code[index]?.value === '{') {
    const close = context.partners.get(index) ?? index;

    return { after: close + 1, end: close, start: index + 1 };
  }

  const statement = readStatement({ context, index });

  return { after: statement.end, end: statement.end, start: index };
}

/**
 * Read a function or class declaration, with an `export`, `default` or `async` before it, or
 * return undefined when the statement is not one.
 * @param {{ context: Omit<SplitStatementsInput, 'start'>, index: number }} input
 * @returns {Statement | undefined}
 */
function readDeclaration({ context, index }) {
  const { code, partners } = context;
  let at = index;

  while (['async', 'default', 'export'].includes(code[at]?.value ?? '')) {
    at += 1;
  }

  if (!DECLARATIONS.has(code[at]?.value ?? '') || code[at - 1]?.value === '.') {
    return;
  }

  const open = scanTo({ context, from: at + 1, values: ['{'] });
  const close = partners.get(open) ?? open;

  return { bodies: [], end: close + 1, start: index };
}

/**
 * Read an expression or declaration statement up to its `;` or the line break that ends it.
 * @param {{ context: Omit<SplitStatementsInput, 'start'>, index: number }} input
 * @returns {Statement}
 */
function readSimple({ context, index }) {
  const { code, end, partners, text } = context;
  let at = index;

  while (at < end) {
    if (code[at]?.value === ';') {
      return { bodies: [], end: at + 1, start: index };
    }

    const last = opens({ code, index: at }) ? (partners.get(at) ?? at) : at;

    if (breaksStatement({ next: code[last + 1], previous: code[last], text }) || last + 1 >= end) {
      return { bodies: [], end: Math.min(last + 1, end), start: index };
    }

    at = last + 1;
  }

  return { bodies: [], end, start: index };
}
