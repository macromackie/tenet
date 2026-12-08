/**
 * Scanning TypeScript type expressions and angle-bracket type lists over a token stream.
 * Used by `strip-ts.mjs` when `node:module` does not provide `stripTypeScriptTypes`.
 */

/** @typedef {import('./tokenize-source.mjs').Token} Token */

/**
 * Result of scanning a type or angle-bracket list. `endIndex` is the next token to inspect
 * (which may still hold trailing characters such as `=` in `>=`), and `endOffset` is the exact
 * character offset where the scanned range ends.
 * @typedef {{ readonly endIndex: number, readonly endOffset: number }} TypeSpan
 */

const PREFIX_KEYWORDS = new Set(['keyof', 'readonly', 'typeof', 'unique']);
const ATOM_KINDS = new Set(['identifier', 'number', 'string', 'template']);
const UNARY_SIGN = new Set(['+', '-']);
const STOP_AFTER_EXPR = new Set(['as', 'extends', 'implements', 'in', 'instanceof', 'of', 'satisfies']);

/**
 * Scan a balanced `<...>` list starting at `start`, handling nested brackets and combined
 * closing tokens (`>>`, `>>>`, `>=`, `>>=`). Returns `undefined` when the list does not close.
 * @param {{ code: readonly Token[], maxTokens?: number, partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {TypeSpan | undefined}
 */
export function scanAngle({ code, maxTokens = 400, partners, start }) {
  if (code[start]?.kind !== 'punctuator' || code[start]?.value !== '<') {
    return undefined;
  }

  let depth = 0;
  const limit = Math.min(code.length, start + maxTokens);

  for (let at = start; at < limit; at += 1) {
    const token = code[at];
    const mate = partners.get(at);

    if (mate !== undefined && mate > at) {
      at = mate;
      continue;
    }

    if (token.kind !== 'punctuator') {
      continue;
    }

    const { value } = token;

    if (value === ';') {
      return undefined;
    }

    if (value === '<' || value === '<<') {
      depth += value.length;
    } else if (/^>+=?$/u.test(value)) {
      const closers = value.endsWith('=') ? value.length - 1 : value.length;

      if (closers >= depth) {
        return { endIndex: depth === value.length ? at + 1 : at, endOffset: token.start + depth };
      }

      depth -= closers;
    }
  }

  return undefined;
}

/**
 * Scan a TypeScript type expression starting at `start`.
 * @param {{ allowPredicate?: boolean, code: readonly Token[], partners: ReadonlyMap<number, number>, start: number, text: string }} input
 * @returns {TypeSpan | undefined}
 */
export function scanType({ allowPredicate = false, code, partners, start, text }) {
  let at = start;
  let endOffset = -1;
  let pendingExtends = 0;
  let conditionalDepth = 0;

  if (code[at]?.kind === 'punctuator' && (code[at].value === '|' || code[at].value === '&')) {
    at += 1;
  }

  if (allowPredicate && code[at]?.kind === 'identifier' && code[at].value === 'asserts') {
    const target = code[at + 1];

    if (target?.kind === 'identifier' && !text.slice(code[at].end, target.start).includes('\n')) {
      at += 2;
      endOffset = target.end;
      if (code[at]?.kind === 'identifier' && code[at].value === 'is' && !text.slice(endOffset, code[at].start).includes('\n')) {
        at += 1;
      } else {
        return { endIndex: at, endOffset };
      }
    }
  }

  while (at < code.length) {
    const primary = scanPrimary({ code, partners, start: at });

    if (primary === undefined) {
      return endOffset >= 0 ? { endIndex: at, endOffset } : undefined;
    }

    at = primary.endIndex;
    endOffset = primary.endOffset;

    if (allowPredicate && conditionalDepth === 0 && code[at]?.kind === 'identifier' && code[at].value === 'is' && !text.slice(endOffset, code[at].start).includes('\n')) {
      at += 1;
      continue;
    }

    const next = code[at];

    if (next === undefined) {
      break;
    }

    if (next.kind === 'punctuator' && (next.value === '|' || next.value === '&')) {
      at += 1;
    } else if (next.kind === 'identifier' && next.value === 'extends') {
      pendingExtends += 1;
      at += 1;
    } else if (next.kind === 'punctuator' && next.value === '?' && pendingExtends > 0) {
      pendingExtends -= 1;
      conditionalDepth += 1;
      at += 1;
    } else if (next.kind === 'punctuator' && next.value === ':' && conditionalDepth > 0) {
      conditionalDepth -= 1;
      at += 1;
    } else {
      break;
    }
  }

  return endOffset >= 0 ? { endIndex: at, endOffset } : undefined;
}

/**
 * Scan one primary type (prefixes, atom, dotted access, type arguments, indexed access,
 * or function/constructor type).
 * @param {{ code: readonly Token[], partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {TypeSpan | undefined}
 */
function scanPrimary({ code, partners, start }) {
  let at = start;

  while (at < code.length) {
    const token = code[at];

    if (token.kind === 'identifier' && PREFIX_KEYWORDS.has(token.value)) {
      at += 1;
    } else if (token.kind === 'identifier' && token.value === 'infer') {
      return code[at + 1]?.kind === 'identifier' ? { endIndex: at + 2, endOffset: code[at + 1].end } : undefined;
    } else if (token.kind === 'identifier' && token.value === 'abstract' && code[at + 1]?.value === 'new') {
      at += 2;
    } else if (token.kind === 'identifier' && token.value === 'new' && (code[at + 1]?.value === '(' || code[at + 1]?.value === '<')) {
      at += 1;
    } else if (token.kind === 'punctuator' && UNARY_SIGN.has(token.value) && code[at + 1]?.kind === 'number') {
      return { endIndex: at + 2, endOffset: code[at + 1].end };
    } else {
      break;
    }
  }

  const atom = scanAtom({ code, partners, start: at });

  if (atom === undefined) {
    return undefined;
  }

  return scanPostfix({ code, endOffset: atom.endOffset, partners, start: atom.endIndex });
}

/** @param {{ code: readonly Token[], partners: ReadonlyMap<number, number>, start: number }} input */
function scanAtom({ code, partners, start }) {
  const token = code[start];

  if (token === undefined) {
    return undefined;
  }

  if (token.kind === 'punctuator' && token.value === '<') {
    const angle = scanAngle({ code, partners, start });
    const close = angle !== undefined && code[angle.endIndex]?.value === '(' ? partners.get(angle.endIndex) : undefined;

    return close !== undefined && code[close + 1]?.value === '=>' ? scanType({ code, partners, start: close + 2, text: '' }) : undefined;
  }

  if (token.kind === 'punctuator' && (token.value === '(' || token.value === '[' || token.value === '{')) {
    const close = partners.get(start);

    if (close === undefined) {
      return undefined;
    }

    return token.value === '(' && code[close + 1]?.value === '=>'
      ? scanType({ code, partners, start: close + 2, text: '' })
      : { endIndex: close + 1, endOffset: code[close].end };
  }

  if (token.kind === 'identifier' && token.value === 'import' && code[start + 1]?.value === '(') {
    const close = partners.get(start + 1);

    return close === undefined ? undefined : { endIndex: close + 1, endOffset: code[close].end };
  }

  if (token.kind === 'template') {
    let cursor = start;

    while (code[cursor]?.kind === 'template' && code[cursor].value.endsWith('${')) {
      const close = partners.get(cursor);

      if (close === undefined) {
        return undefined;
      }

      cursor = close;
    }

    return { endIndex: cursor + 1, endOffset: code[cursor].end };
  }

  return ATOM_KINDS.has(token.kind) ? { endIndex: start + 1, endOffset: token.end } : undefined;
}

/** @param {{ code: readonly Token[], endOffset: number, partners: ReadonlyMap<number, number>, start: number }} input */
function scanPostfix({ code, endOffset, partners, start }) {
  let at = start;
  let offset = endOffset;

  while (at < code.length) {
    const next = code[at];

    if (next.kind === 'punctuator' && next.value === '.' && code[at + 1]?.kind === 'identifier') {
      offset = code[at + 1].end;
      at += 2;
    } else if (next.kind === 'punctuator' && next.value === '[') {
      const close = partners.get(at);

      if (close === undefined) {
        break;
      }

      offset = code[close].end;
      at = close + 1;
    } else if (next.kind === 'punctuator' && next.value === '<') {
      const angle = scanAngle({ code, partners, start: at });

      if (angle === undefined) {
        break;
      }

      offset = angle.endOffset;
      at = angle.endIndex;
      if (code[at] !== undefined && code[at].start < angle.endOffset) {
        break;
      }
    } else {
      break;
    }
  }

  return { endIndex: at, endOffset: offset };
}

/**
 * Scan `<TypeArgs>` in expression position (`fn<T>(x)`, `new Foo<T>()`, `tag<T>\`...\``) and
 * verify every comma-separated item parses as a type up to the matching `>`.
 * @param {{ code: readonly Token[], partners: ReadonlyMap<number, number>, start: number, text: string }} input
 * @returns {TypeSpan | undefined}
 */
export function scanCallTypeArgs({ code, partners, start, text }) {
  const angle = scanAngle({ code, partners, start });

  if (angle === undefined) {
    return undefined;
  }

  let at = start + 1;

  if (at >= angle.endIndex && angle.endOffset === code[start].end + 1) {
    return undefined;
  }

  while (at < angle.endIndex) {
    const item = scanType({ code, partners, start: at, text });

    if (item === undefined || item.endOffset > angle.endOffset) {
      return undefined;
    }

    if (item.endOffset === angle.endOffset) {
      break;
    }

    at = item.endIndex;
    if (code[at]?.kind === 'punctuator' && code[at].value === ',') {
      at += 1;
    } else if (code[at]?.kind === 'punctuator' && /^>+=?$/u.test(code[at].value) && code[at].start < angle.endOffset) {
      break;
    } else {
      return undefined;
    }
  }

  const after = code[angle.endIndex];
  const isInstantiation =
    after === undefined ||
    (after.kind === 'punctuator' && ['(', ')', ',', ';', ']', '{', '}', '.'].includes(after.value)) ||
    after.kind === 'template' ||
    (after.kind === 'identifier' && STOP_AFTER_EXPR.has(after.value));

  return isInstantiation ? angle : undefined;
}
