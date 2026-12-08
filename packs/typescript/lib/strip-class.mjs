/**
 * Class declaration, expression, and class-body blanking for `strip-ts.mjs`.
 */
import { scanAngle, scanType } from './scan-type.mjs';
import {
  findTopLevelToken,
  handleCallable,
  skipDecorators,
  skipStatementEnd,
} from './strip-callable.mjs';

/** @typedef {import('./strip-callable.mjs').StripContext} StripContext */
/** @typedef {import('./tokenize-source.mjs').Token} Token */

const CLASS_MODIFIERS = new Set(['abstract', 'accessor', 'async', 'declare', 'override', 'private', 'protected', 'public', 'readonly', 'static']);
const TS_MODIFIERS = new Set(['abstract', 'declare', 'override', 'private', 'protected', 'public', 'readonly']);

/** @param {{ at: number, ctx: StripContext, end: number }} input */
export function handleClass({ at, ctx, end }) {
  const { code } = ctx;
  let cursor = at + 1;

  if (code[cursor]?.kind === 'identifier' && code[cursor].value !== 'extends' && code[cursor].value !== 'implements') {
    cursor += 1;
  }

  if (code[cursor]?.value === '<') {
    const angle = scanAngle({ code, partners: ctx.partners, start: cursor });

    if (angle !== undefined) {
      ctx.blank(code[cursor].start, angle.endOffset);
      cursor = angle.endIndex;
    }
  }

  if (code[cursor]?.value === 'extends') {
    cursor += 1;
    let stop = cursor;

    while (stop < end && code[stop].value !== '{' && code[stop].value !== 'implements') {
      const mate = ctx.partners.get(stop);

      stop = (mate !== undefined && mate > stop ? mate : stop) + 1;
    }
    ctx.walk({ end: stop, start: cursor });
    cursor = stop;
  }

  if (code[cursor]?.value === 'implements') {
    const open = findTopLevelToken(ctx, cursor + 1, end, '{');

    if (open !== undefined) {
      ctx.blank(code[cursor].start, code[open].start);
      cursor = open;
    }
  }

  if (code[cursor]?.value !== '{') {
    return cursor;
  }

  const close = ctx.partners.get(cursor) ?? cursor;

  walkClassBody({ ctx, end: close, start: cursor + 1 });

  return close + 1;
}

/** @param {{ ctx: StripContext, end: number, start: number }} input */
function walkClassBody({ ctx, end, start }) {
  const { code } = ctx;
  let at = start;

  while (at < end) {
    if (code[at].value === ';') {
      at += 1;
      continue;
    }

    at = skipDecorators({ at, ctx, limit: end });
    if (at >= end) {
      break;
    }

    const memberStart = code[at].start;
    let isErased = false;
    /** @type {Token[]} */
    const tsMods = [];

    while (at < end && code[at].kind === 'identifier' && CLASS_MODIFIERS.has(code[at].value)) {
      const after = code[at + 1];

      if (after === undefined || ['(', '<', ':', '?', '!', '=', ';', '}'].includes(after.value)) {
        break;
      }

      if (code[at].value === 'static' && after.value === '{') {
        const close = ctx.partners.get(at + 1) ?? at + 1;

        ctx.walk({ end: close, start: at + 2 });
        at = close + 1;
        isErased = false;
        tsMods.length = 0;
        break;
      }

      isErased ||= code[at].value === 'abstract' || code[at].value === 'declare';
      if (TS_MODIFIERS.has(code[at].value)) {
        tsMods.push(code[at]);
      }
      at += 1;
    }

    if (at < end && code[at].value !== ';') {
      at = stepClassMember({ at, ctx, end, isErased, memberStart, tsMods });
    }
  }
}

/** @param {{ at: number, ctx: StripContext, end: number, isErased: boolean, memberStart: number, tsMods: readonly Token[] }} input */
function stepClassMember({ at, ctx, end, isErased, memberStart, tsMods }) {
  const { code } = ctx;
  let cursor = at;

  if (code[cursor].value === '[') {
    const close = ctx.partners.get(cursor) ?? cursor;

    if (code[close + 1]?.value === ':' && findTopLevelToken(ctx, cursor + 1, close, ':') !== undefined) {
      const span = scanType({ code, partners: ctx.partners, start: close + 2, text: ctx.text });
      const stopIdx = span === undefined ? skipStatementEnd(ctx, close + 2, end) : code[span.endIndex]?.value === ';' ? span.endIndex + 1 : span.endIndex;

      ctx.blank(memberStart, code[stopIdx - 1].end);

      return stopIdx;
    }

    ctx.walk({ end: close, start: cursor + 1 });
    cursor = close + 1;
  } else {
    if ((code[cursor].value === 'get' || code[cursor].value === 'set') && code[cursor + 1] !== undefined && !['(', '<', ':', '?', '!', '=', ';', '}'].includes(code[cursor + 1].value)) {
      cursor += 1;
    }
    if (code[cursor]?.value === '*') {
      cursor += 1;
    }
    if (code[cursor]?.value === '[') {
      const close = ctx.partners.get(cursor) ?? cursor;

      ctx.walk({ end: close, start: cursor + 1 });
      cursor = close + 1;
    } else {
      cursor += 1;
    }
  }

  const isConstructor = code[cursor - 1]?.value === 'constructor';

  if (code[cursor]?.value === '?' || code[cursor]?.value === '!') {
    ctx.blank(code[cursor].start, code[cursor].end);
    cursor += 1;
  }

  if (code[cursor]?.value === '<' || code[cursor]?.value === '(') {
    const result = handleCallable({ allowOverload: true, at: cursor, ctx, declStart: memberStart, isConstructor, isErased });

    if (!isErased && result.hasBody) {
      for (const mod of tsMods) {
        ctx.blank(mod.start, mod.end);
      }
    }

    return result.next;
  }

  if (isErased) {
    const stop = skipStatementEnd(ctx, cursor, end);

    ctx.blank(memberStart, code[stop - 1].end);

    return stop;
  }

  for (const mod of tsMods) {
    ctx.blank(mod.start, mod.end);
  }

  if (code[cursor]?.value === ':') {
    const span = scanType({ code, partners: ctx.partners, start: cursor + 1, text: ctx.text });

    if (span !== undefined) {
      ctx.blank(code[cursor].start, span.endOffset);
      cursor = span.endIndex;
    }
  }

  if (code[cursor]?.value === '=') {
    const stop = skipStatementEnd(ctx, cursor + 1, end);

    ctx.walk({ end: stop, start: cursor + 1 });

    return stop;
  }

  return cursor;
}
