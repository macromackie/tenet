/**
 * Shared token utilities and function/parameter blanking for `strip-ts.mjs`.
 */
import { scanAngle, scanType } from './scan-type.mjs';

/** @typedef {import('./tokenize-source.mjs').Token} Token */

/**
 * @typedef {{
 *   readonly blank: (start: number, end: number) => void,
 *   readonly code: readonly Token[],
 *   readonly partners: ReadonlyMap<number, number>,
 *   readonly text: string,
 *   readonly walk: (input: { end: number, start: number }) => void,
 * }} StripContext
 */

const PARAM_MODIFIERS = new Set(['override', 'private', 'protected', 'public', 'readonly']);

/**
 * Create an Error carrying Node's TypeScript stripper error code.
 * @param {{ code: string, message: string }} input
 * @returns {Error & { code: string }}
 */
export function syntaxError({ code, message }) {
  return Object.assign(new Error(message), { code });
}

/** @param {StripContext} ctx @param {number} left @param {number} right */
export function sameLine(ctx, left, right) {
  return ctx.code[left] !== undefined && ctx.code[right] !== undefined && !ctx.text.slice(ctx.code[left].end, ctx.code[right].start).includes('\n');
}

/** @param {StripContext} ctx @param {number} index @param {number} rangeStart */
export function atStatementStart(ctx, index, rangeStart) {
  if (index <= rangeStart) {
    return true;
  }

  const prev = ctx.code[index - 1];

  if (prev.kind === 'punctuator' && [';', '{', '}'].includes(prev.value)) {
    return true;
  }

  return !sameLine(ctx, index - 1, index) && (prev.kind !== 'punctuator' || [')', ']', '}', '++', '--', '!'].includes(prev.value));
}

/** @param {StripContext} ctx @param {number} start @param {number} limit */
export function skipStatementEnd(ctx, start, limit) {
  let at = start;

  while (at < limit) {
    const mate = ctx.partners.get(at);

    if (mate !== undefined && mate > at) {
      at = mate + 1;
      continue;
    }
    if (ctx.code[at].kind === 'punctuator' && ctx.code[at].value === ';') {
      return at + 1;
    }
    if (at > start && !sameLine(ctx, at - 1, at) && atStatementStart(ctx, at, start)) {
      return at;
    }
    at += 1;
  }

  return limit;
}

/** @param {StripContext} ctx @param {number} start @param {number} end @param {string} target */
export function findTopLevelToken(ctx, start, end, target) {
  let at = start;

  while (at < end) {
    if (ctx.code[at].value === target) {
      return at;
    }

    const mate = ctx.partners.get(at);

    at = (mate !== undefined && mate > at ? mate : at) + 1;
  }

  return undefined;
}

/** @param {{ at: number, ctx: StripContext, limit: number }} input */
export function skipDecorators({ at, ctx, limit }) {
  const { code } = ctx;
  let cursor = at;

  while (cursor < limit && code[cursor].value === '@') {
    cursor += 1;
    while (cursor < limit && code[cursor].kind === 'identifier' && code[cursor + 1]?.value === '.') {
      cursor += 2;
    }
    if (cursor < limit && code[cursor].kind === 'identifier') {
      cursor += 1;
    }
    if (code[cursor]?.value === '(') {
      const close = ctx.partners.get(cursor) ?? cursor;

      ctx.walk({ end: close, start: cursor + 1 });
      cursor = close + 1;
    }
  }

  return cursor;
}

/** @param {{ at: number, ctx: StripContext, declStart: number }} input */
export function handleFunction({ at, ctx, declStart }) {
  const { code } = ctx;
  let cursor = at + 1;

  if (code[cursor]?.value === '*') {
    cursor += 1;
  }
  if (code[cursor]?.kind === 'identifier') {
    cursor += 1;
  }

  return handleCallable({ allowOverload: true, at: cursor, ctx, declStart, isConstructor: false, isErased: false }).next;
}

/** @param {{ allowOverload: boolean, at: number, ctx: StripContext, declStart: number, isConstructor: boolean, isErased: boolean }} input */
export function handleCallable({ allowOverload, at, ctx, declStart, isConstructor, isErased }) {
  const { code } = ctx;
  const angleSpan = code[at]?.value === '<' ? scanAngle({ code, partners: ctx.partners, start: at }) : undefined;
  const open = angleSpan === undefined ? at : angleSpan.endIndex;

  if (code[open]?.value !== '(') {
    return { hasBody: false, next: open };
  }

  const close = ctx.partners.get(open) ?? open;
  const returnSpan = code[close + 1]?.value === ':' ? scanType({ allowPredicate: true, code, partners: ctx.partners, start: close + 2, text: ctx.text }) : undefined;
  const afterClose = returnSpan === undefined ? close + 1 : returnSpan.endIndex;

  if (code[afterClose]?.value === '{' && !isErased) {
    if (angleSpan !== undefined) {
      ctx.blank(code[at].start, angleSpan.endOffset);
    }
    blankParameters({ close, ctx, isConstructor, open });
    if (returnSpan !== undefined) {
      ctx.blank(code[close + 1].start, returnSpan.endOffset);
    }

    const bodyClose = ctx.partners.get(afterClose) ?? afterClose;

    ctx.walk({ end: bodyClose, start: afterClose + 1 });

    return { hasBody: true, next: bodyClose + 1 };
  }

  if (allowOverload || isErased) {
    const hasSemi = code[afterClose]?.value === ';';

    ctx.blank(declStart, hasSemi ? code[afterClose].end : returnSpan?.endOffset ?? code[close].end);

    return { hasBody: false, next: hasSemi ? afterClose + 1 : afterClose };
  }

  return { hasBody: false, next: afterClose };
}

/** @param {{ close: number, ctx: StripContext, isConstructor: boolean, open: number }} input */
export function blankParameters({ close, ctx, isConstructor, open }) {
  const { code } = ctx;
  let at = open + 1;
  let first = true;

  while (at < close) {
    at = skipDecorators({ at, ctx, limit: close });
    if (at >= close) {
      break;
    }

    if (isConstructor && PARAM_MODIFIERS.has(code[at].value) && (code[at + 1]?.kind === 'identifier' || ['[', '{'].includes(code[at + 1]?.value ?? ''))) {
      throw syntaxError({ code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX', message: 'TypeScript parameter property is not supported in strip-only mode' });
    }

    if (first && code[at].value === 'this' && code[at + 1]?.value === ':') {
      const span = scanType({ code, partners: ctx.partners, start: at + 2, text: ctx.text });
      const endIdx = span?.endIndex ?? at + 2;
      const comma = code[endIdx]?.value === ',';

      ctx.blank(code[at].start, comma ? code[endIdx].end : span?.endOffset ?? code[at + 1].end);
      at = comma ? endIdx + 1 : endIdx;
      first = false;
      continue;
    }

    first = false;
    if (code[at].value === '...') {
      at += 1;
    }
    if (code[at]?.value === '{' || code[at]?.value === '[') {
      const patClose = ctx.partners.get(at) ?? at;

      ctx.walk({ end: patClose, start: at + 1 });
      at = patClose + 1;
    } else if (at < close) {
      at += 1;
    }
    if (code[at]?.value === '?') {
      ctx.blank(code[at].start, code[at].end);
      at += 1;
    }
    if (code[at]?.value === ':') {
      const span = scanType({ code, partners: ctx.partners, start: at + 1, text: ctx.text });

      if (span !== undefined) {
        ctx.blank(code[at].start, span.endOffset);
        at = span.endIndex;
      }
    }

    const exprStart = at;

    while (at < close && code[at].value !== ',') {
      const mate = ctx.partners.get(at);

      at = (mate !== undefined && mate > at ? mate : at) + 1;
    }
    if (at > exprStart) {
      ctx.walk({ end: at, start: exprStart });
    }
    at += 1;
  }
}
