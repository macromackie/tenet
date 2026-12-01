/**
 * TypeScript syntax that does not erase: an `enum`, a `namespace` or `module` block with values,
 * a constructor parameter property, `import x = ...`, `export = ...` and a `<Type>value`
 * assertion. Node's type stripper rejects each of them, so before stripping each one is masked
 * into an erasable form of the same length, and after stripping the parts that are code take
 * their own text back. Offsets never move.
 */
import { matchBrackets } from './match-brackets.mjs';

/** @typedef {import('./tokenize-source.mjs').Token} Token */

/** @typedef {{ readonly jsx: boolean, readonly masked: string, readonly text: string, readonly tokens: readonly Token[] }} MaskSyntaxInput */

/**
 * A masked namespace: its braces, its header from `export` or `namespace` up to `{`, and each
 * `export` in its body with the token that follows it.
 * @typedef {{ readonly close: Token, readonly exports: readonly { readonly next: Token, readonly token: Token }[], readonly header: readonly [number, number], readonly open: Token }} Namespace
 */

const PARAMETER_MODIFIERS = new Set(['override', 'private', 'protected', 'public', 'readonly']);
const EXPRESSION_WORDS = new Set(['await', 'case', 'delete', 'in', 'instanceof', 'of', 'return', 'throw', 'typeof', 'void', 'yield']);
const VALUE_ENDS = new Set([')', ']', '}', '++', '--']);
const AMBIENT_HEADS = new Set(['global', 'module', 'namespace']);
const MAX_TYPE_ARGUMENT_TOKENS = 200;

/**
 * Mask every construct that does not erase. `restore` turns the stripped mask into the stripped
 * text: an enum, a parameter property's name, `import x =` and `export =` are code; a namespace is
 * code when its body keeps any code, and erased like the stripper erases a type-only namespace
 * otherwise; a parameter property's modifiers and an assertion's type are blank.
 * @param {MaskSyntaxInput} input The text, its stripper-ready mask (JSX masked in a `.tsx` file) and its tokens.
 * @returns {{ masked: string, restore: (stripped: string) => string }}
 */
export function maskSyntax({ jsx, masked, text, tokens }) {
  const code = tokens.filter((token) => token.kind !== 'comment');
  const partners = matchBrackets({ tokens: code });
  const enclosing = listEnclosingBraces({ code, partners });
  const mask = masked.split('');
  /** @type {[number, number][]} */
  const kept = [];
  /** @type {Namespace[]} */
  const namespaces = [];
  const write = ({ end, start, value = '' }) => {
    for (let at = start; at < end; at += 1) {
      const isBreak = text[at] === '\n' || text[at] === '\r';

      mask[at] = value[at - start] ?? (isBreak ? text[at] : ' ');
    }
  };
  const ambient = listAmbientRanges({ code, partners });
  const context = { code, partners, text };

  for (const [index, token] of code.entries()) {
    const isAmbient = ambient.some(([open, close]) => index > open && index < close);

    if (!isAmbient && token.kind === 'identifier') {
      maskConstruct({ context, enclosing, index, kept, namespaces, write });
    } else if (!isAmbient && !jsx && token.kind === 'punctuator' && token.value === '<') {
      maskAssertion({ code, index, partners, write });
    }
  }

  return { masked: mask.join(''), restore: (stripped) => restoreSyntax({ kept, namespaces, stripped, text }) };
}

/**
 * Mask the construct that starts at one identifier, if any.
 * @param {{ context: { code: readonly Token[], partners: ReadonlyMap<number, number>, text: string }, enclosing: readonly number[], index: number, kept: [number, number][], namespaces: Namespace[], write: (input: { end: number, start: number, value?: string }) => void }} input
 */
function maskConstruct({ context, enclosing, index, kept, namespaces, write }) {
  const { code, partners } = context;
  const token = code[index];
  const next = code[index + 1];
  const first = code[index - 1]?.value === 'export' ? index - 1 : index;

  if (token.value === 'enum' && next?.kind === 'identifier' && code[index + 2]?.value === '{') {
    const start = code[index - 1]?.value === 'const' ? index - 1 : index;
    const head = code[start - 1]?.value === 'export' ? start - 1 : start;

    if (code[start - 1]?.value !== 'declare' && startsStatement({ context, index: head })) {
      const end = code[partners.get(index + 2) ?? index + 2].end;

      write({ end, start: code[head].start, value: ';' });
      kept.push([code[head].start, end]);
    }
  } else if (AMBIENT_HEADS.has(token.value) && token.value !== 'global' && next?.kind === 'identifier' && startsStatement({ context, index: first })) {
    const open = skipDottedName({ code, index: index + 1 });

    if (code[open]?.value === '{' && !context.text.slice(token.end, next.start).includes('\n')) {
      const close = code[partners.get(open) ?? open];
      const exports = code.flatMap((inner, at) => (at > open && enclosing[at] === open && inner.value === 'export' && inner.kind === 'identifier' ? [{ next: code[at + 1], token: inner }] : []));

      write({ end: code[open].start, start: code[first].start });
      for (const { token: inner } of exports) {
        write({ end: inner.end, start: inner.start });
      }
      namespaces.push({ close, exports, header: [code[first].start, code[open].start], open: code[open] });
    }
  } else if (token.value === 'constructor' && next?.value === '(' && !['.', '?.'].includes(code[index - 1]?.value ?? '')) {
    maskParameterProperties({ code, open: index + 1, partners, write });
  } else if (token.value === 'import' && next?.kind === 'identifier' && code[index + 2]?.value === '=' && startsStatement({ context, index: first })) {
    write({ end: token.end, start: token.start, value: 'const ' });
    kept.push([token.start, token.end]);
  } else if (token.value === 'export' && next?.value === '=' && startsStatement({ context, index })) {
    write({ end: next.end, start: token.start, value: 'void' });
    kept.push([token.start, next.end]);
  }
}

/**
 * Blank the modifiers of each parameter property in a constructor's parameter list.
 * @param {{ code: readonly Token[], open: number, partners: ReadonlyMap<number, number>, write: (input: { end: number, start: number }) => void }} input
 */
function maskParameterProperties({ code, open, partners, write }) {
  const close = partners.get(open) ?? open;
  let index = open + 1;

  while (index < close) {
    while (code[index]?.value === '@') {
      index = skipDottedName({ code, index: index + 1 });
      index = code[index]?.value === '(' ? (partners.get(index) ?? index) + 1 : index;
    }

    while (PARAMETER_MODIFIERS.has(code[index]?.value ?? '') && (code[index + 1]?.kind === 'identifier' || ['[', '{'].includes(code[index + 1]?.value ?? ''))) {
      write({ end: code[index].end, start: code[index].start });
      index += 1;
    }

    while (index < close && code[index].value !== ',') {
      index = (partners.has(index) && partners.get(index) > index ? partners.get(index) : index) + 1;
    }

    index += 1;
  }
}

/**
 * Blank a `<Type>value` assertion's type when the `<` at `index` opens one. A generic arrow
 * function, `<T>(value: T) => value`, erases already and is left alone.
 * @param {{ code: readonly Token[], index: number, partners: ReadonlyMap<number, number>, write: (input: { end: number, start: number }) => void }} input
 */
function maskAssertion({ code, index, partners, write }) {
  const token = code[index];
  const previous = code[index - 1];
  const startsExpression = previous?.kind === 'identifier' ? EXPRESSION_WORDS.has(previous.value) : previous?.kind === 'punctuator' && !VALUE_ENDS.has(previous.value);

  if (!startsExpression) {
    return;
  }

  let depth = 0;
  let at = index;

  for (; at < code.length && at - index < MAX_TYPE_ARGUMENT_TOKENS; at += 1) {
    const value = code[at].kind === 'punctuator' ? code[at].value : '';

    depth += /^<+$/u.test(value) ? value.length : 0;
    depth -= /^>+$/u.test(value) ? value.length : 0;
    at = partners.has(at) && partners.get(at) > at ? partners.get(at) : at;

    if (depth <= 0 || value === ';') {
      break;
    }
  }

  const after = code[at + 1]?.value === '(' ? code[(partners.get(at + 1) ?? at) + 1] : undefined;
  const isArrow = after?.value === '=>' || after?.value === ':';

  if (depth === 0 && !isArrow) {
    write({ end: code[at].end, start: token.start });
  }
}

/**
 * The stripped text with each kept range of code back in place, and each namespace erased when
 * nothing in its body is code, innermost first. An `export` in a namespace body is code when
 * what it exports is.
 * @param {{ kept: readonly [number, number][], namespaces: readonly Namespace[], stripped: string, text: string }} input
 * @returns {string}
 */
function restoreSyntax({ kept, namespaces, stripped, text }) {
  const output = stripped.split('');
  const restore = ([start, end]) => {
    for (let at = start; at < end; at += 1) {
      output[at] = text[at] ?? ' ';
    }
  };

  for (const namespace of namespaces.toSorted((left, right) => right.open.start - left.open.start)) {
    const body = output.slice(namespace.open.end, namespace.close.start).join('');

    if (/^\s*$/u.test(body)) {
      output[namespace.open.start] = ' ';
      output[namespace.close.start] = ' ';
    } else {
      restore(namespace.header);
      for (const { token } of namespace.exports.filter((entry) => !/\s/u.test(output[entry.next.start] ?? ' '))) {
        restore([token.start, token.end]);
      }
    }
  }

  for (const range of kept) {
    restore(range);
  }

  return output.join('');
}

/**
 * Tell whether the token at `index` starts a statement: it is the first token, follows `;`, `{`
 * or `}`, or starts a new line.
 * @param {{ context: { code: readonly Token[], text: string }, index: number }} input
 * @returns {boolean}
 */
function startsStatement({ context, index }) {
  const previous = context.code[index - 1];

  return previous === undefined || (previous.kind === 'punctuator' && [';', '{', '}'].includes(previous.value)) || context.text.slice(previous.end, context.code[index].start).includes('\n');
}

/**
 * The index after a dotted name such as `Outer.Inner` that starts at `index`.
 * @param {{ code: readonly Token[], index: number }} input
 * @returns {number}
 */
function skipDottedName({ code, index }) {
  let at = index + 1;

  while (code[at]?.value === '.' && code[at + 1]?.kind === 'identifier') {
    at += 2;
  }

  return at;
}

/**
 * For each token, the index of the innermost `{` around it, or -1.
 * @param {{ code: readonly Token[], partners: ReadonlyMap<number, number> }} input
 * @returns {readonly number[]}
 */
function listEnclosingBraces({ code, partners }) {
  const enclosing = [];
  const open = [];

  for (const [index, token] of code.entries()) {
    if (partners.has(index) && partners.get(index) < index) {
      open.pop();
    }

    enclosing.push(open.findLast((at) => code[at].value === '{') ?? -1);

    if (partners.has(index) && partners.get(index) > index) {
      open.push(index);
    }
  }

  return enclosing;
}

/**
 * The bracket ranges of `declare namespace`, `declare module` and `declare global` blocks, by
 * token index. Everything in them is erased already.
 * @param {{ code: readonly Token[], partners: ReadonlyMap<number, number> }} input
 * @returns {readonly [number, number][]}
 */
function listAmbientRanges({ code, partners }) {
  const ranges = [];

  for (const [index, token] of code.entries()) {
    if (token.value === 'declare' && AMBIENT_HEADS.has(code[index + 1]?.value ?? '')) {
      const open = code.findIndex((inner, at) => at > index && inner.value === '{');

      if (open !== -1) {
        ranges.push([open, partners.get(open) ?? code.length]);
      }
    }
  }

  return ranges;
}
