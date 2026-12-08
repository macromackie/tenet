/**
 * Offset-preserving TypeScript type blanker for runtimes (such as Bun) where `node:module`
 * does not export `stripTypeScriptTypes`. Replaces every erasable type construct with spaces
 * while keeping line breaks intact, and throws `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` on syntax
 * that does not erase (`enum`, value `namespace`/`module`, parameter property, `import =`,
 * `export =`, and `<Type>value` assertions).
 */
import { matchBrackets } from './match-brackets.mjs';
import { scanAngle, scanCallTypeArgs, scanType } from './scan-type.mjs';
import {
  atStatementStart,
  blankParameters,
  handleFunction,
  sameLine,
  syntaxError,
} from './strip-callable.mjs';
import { handleClass } from './strip-class.mjs';
import { handleDeclaration, handleExport, handleImport } from './strip-decls.mjs';
import { tokenizeSource } from './tokenize-source.mjs';

/** @typedef {import('./strip-callable.mjs').StripContext} StripContext */

const CONTROL_HEADS = new Set(['for', 'if', 'while', 'with']);
const EXPR_KEYWORDS = new Set(['await', 'case', 'delete', 'else', 'in', 'instanceof', 'new', 'of', 'return', 'throw', 'typeof', 'void', 'yield']);
const VALUE_ENDS = new Set([')', ']', '}', '++', '--']);

/**
 * Strip all erasable TypeScript types from `text`, preserving character offsets and line breaks.
 * @param {string} text
 * @returns {string}
 */
export function stripTypeScript(text) {
  if (typeof globalThis.Bun?.Transpiler === 'function') {
    try {
      new globalThis.Bun.Transpiler({ loader: 'ts' }).transformSync(text);
    } catch (error) {
      throw syntaxError({ code: 'ERR_INVALID_TYPESCRIPT_SYNTAX', message: error instanceof Error ? error.message : String(error) });
    }
  }

  const tokens = tokenizeSource({ stripped: text, text });
  const code = tokens.filter((token) => token.kind !== 'comment');
  const partners = matchBrackets({ tokens: code });
  const output = text.split('');
  const blank = (start, end) => {
    for (let at = start; at < end; at += 1) {
      if (text[at] !== '\n' && text[at] !== '\r') {
        output[at] = ' ';
      }
    }
  };
  /** @type {StripContext} */
  const ctx = {
    blank,
    code,
    partners,
    text,
    walk: ({ end, start }) => walkRange({ ctx, end, start }),
  };

  walkRange({ ctx, end: code.length, start: 0 });

  return output.join('');
}

/** @param {{ ctx: StripContext, end: number, start: number }} input */
function walkRange({ ctx, end, start }) {
  let at = start;

  while (at < end) {
    const next = stepStatement({ at, ctx, end, start });

    at = next ?? stepExpression({ at, ctx, end });
  }
}

/** @param {{ at: number, ctx: StripContext, end: number, start: number }} input */
function stepStatement({ at, ctx, end, start }) {
  if (!atStatementStart(ctx, at, start) || ctx.code[at].kind !== 'identifier') {
    return undefined;
  }

  const { value } = ctx.code[at];

  if (value === 'export') {
    return handleExport({ at, ctx, end });
  }

  if (value === 'import') {
    return handleImport({ at, ctx, end, exportStart: undefined });
  }

  return handleDeclaration({ at, ctx, declStart: ctx.code[at].start, end });
}

/** @param {{ at: number, ctx: StripContext, end: number }} input */
function stepExpression({ at, ctx, end }) {
  const { code } = ctx;
  const token = code[at];
  const prev = code[at - 1];
  const isMember = prev?.value === '.' || prev?.value === '?.';

  if (token.kind === 'identifier' && !isMember) {
    if (['const', 'let', 'var'].includes(token.value)) {
      return handleVarDecl({ at, ctx, end });
    }
    if (token.value === 'catch' && code[at + 1]?.value === '(') {
      const close = ctx.partners.get(at + 1) ?? at + 1;

      blankParameters({ close, ctx, isConstructor: false, open: at + 1 });

      return close + 1;
    }
    if (token.value === 'class') {
      return handleClass({ at, ctx, end });
    }
    if (token.value === 'function') {
      return handleFunction({ at, ctx, declStart: token.start });
    }
    if ((token.value === 'as' || token.value === 'satisfies') && isBinaryTypeOp(ctx, at)) {
      const span = scanType({ code, partners: ctx.partners, start: at + 1, text: ctx.text });

      if (span !== undefined) {
        ctx.blank(token.start, span.endOffset);

        return span.endIndex;
      }
    }
  }

  if (token.kind === 'punctuator' && token.value === '!' && isPostfixNonNull(ctx, at)) {
    ctx.blank(token.start, token.end);

    return at + 1;
  }

  if (token.kind === 'punctuator' && token.value === '<') {
    return handleAngleToken({ at, ctx });
  }

  if (token.kind === 'punctuator' && token.value === '(') {
    return handleOpenParen({ at, ctx, prev });
  }

  return at + 1;
}

/** @param {{ at: number, ctx: StripContext, prev: import('./tokenize-source.mjs').Token | undefined }} input */
function handleOpenParen({ at, ctx, prev }) {
  const { code } = ctx;
  const close = ctx.partners.get(at);

  if (close === undefined) {
    return at + 1;
  }

  const arrow = tryArrowAfterParen({ close, ctx, open: at });

  if (arrow !== undefined) {
    return arrow;
  }

  if (code[close + 1]?.value === ':') {
    const ret = scanType({ allowPredicate: true, code, partners: ctx.partners, start: close + 2, text: ctx.text });

    if (ret !== undefined && code[ret.endIndex]?.value === '{') {
      blankParameters({ close, ctx, isConstructor: false, open: at });
      ctx.blank(code[close + 1].start, ret.endOffset);

      return ret.endIndex;
    }
  }

  if (code[close + 1]?.value === '{' && prev !== undefined && (prev.kind === 'identifier' || prev.kind === 'string' || prev.kind === 'number' || prev.value === ']') && !CONTROL_HEADS.has(prev.value)) {
    blankParameters({ close, ctx, isConstructor: false, open: at });

    return close + 1;
  }

  return at + 1;
}

/** @param {{ at: number, ctx: StripContext, end: number }} input */
function handleVarDecl({ at, ctx, end }) {
  const { code } = ctx;
  let cursor = at + 1;

  while (cursor < end) {
    if (code[cursor].value === '{' || code[cursor].value === '[') {
      const close = ctx.partners.get(cursor) ?? cursor;

      ctx.walk({ end: close, start: cursor + 1 });
      cursor = close + 1;
    } else if (code[cursor].kind === 'identifier') {
      cursor += 1;
    } else {
      return cursor;
    }

    if (code[cursor]?.value === '!' && code[cursor + 1]?.value === ':') {
      ctx.blank(code[cursor].start, code[cursor].end);
      cursor += 1;
    }

    if (code[cursor]?.value === ':') {
      const span = scanType({ code, partners: ctx.partners, start: cursor + 1, text: ctx.text });

      if (span !== undefined) {
        ctx.blank(code[cursor].start, span.endOffset);
        cursor = span.endIndex;
      }
    }

    if (code[cursor]?.value === '=') {
      cursor += 1;
      const exprStart = cursor;

      while (cursor < end && code[cursor].value !== ',' && code[cursor].value !== ';') {
        const mate = ctx.partners.get(cursor);

        if (mate !== undefined && mate > cursor) {
          cursor = mate + 1;
        } else if (cursor > exprStart && !sameLine(ctx, cursor - 1, cursor) && atStatementStart(ctx, cursor, exprStart)) {
          break;
        } else {
          cursor += 1;
        }
      }

      ctx.walk({ end: cursor, start: exprStart });
    }

    if (code[cursor]?.value !== ',') {
      return cursor;
    }

    cursor += 1;
  }

  return cursor;
}

/** @param {{ at: number, ctx: StripContext }} input */
function handleAngleToken({ at, ctx }) {
  const { code } = ctx;
  const prev = code[at - 1];
  const prevIsMember = code[at - 2]?.value === '.' || code[at - 2]?.value === '?.';
  const startsExpr =
    prev === undefined ||
    (prev.kind === 'identifier' && !prevIsMember && (EXPR_KEYWORDS.has(prev.value) || prev.value === 'async')) ||
    (prev.kind === 'punctuator' && !VALUE_ENDS.has(prev.value));

  const angle = scanAngle({ code, partners: ctx.partners, start: at });

  if (startsExpr) {
    if (angle !== undefined && code[angle.endIndex]?.value === '(') {
      const close = ctx.partners.get(angle.endIndex);
      const arrow = close === undefined ? undefined : tryArrowAfterParen({ close, ctx, open: angle.endIndex });

      if (arrow !== undefined) {
        ctx.blank(code[at].start, angle.endOffset);

        return arrow;
      }
    }

    if (angle !== undefined) {
      throw syntaxError({ code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX', message: 'TypeScript angle-bracket type assertion is not supported in strip-only mode' });
    }

    return at + 1;
  }

  if (angle !== undefined && code[angle.endIndex]?.value === '(') {
    const close = ctx.partners.get(angle.endIndex);
    const ret = close !== undefined && code[close + 1]?.value === ':' ? scanType({ allowPredicate: true, code, partners: ctx.partners, start: close + 2, text: ctx.text }) : undefined;

    if (close !== undefined && (code[close + 1]?.value === '{' || (ret !== undefined && code[ret.endIndex]?.value === '{'))) {
      ctx.blank(code[at].start, angle.endOffset);

      return angle.endIndex;
    }
  }

  const callArgs = scanCallTypeArgs({ code, partners: ctx.partners, start: at, text: ctx.text });

  if (callArgs !== undefined) {
    ctx.blank(code[at].start, callArgs.endOffset);

    return callArgs.endIndex;
  }

  return at + 1;
}

/** @param {{ close: number, ctx: StripContext, open: number }} input */
function tryArrowAfterParen({ close, ctx, open }) {
  const { code } = ctx;

  if (code[close + 1]?.value === '=>') {
    blankParameters({ close, ctx, isConstructor: false, open });

    return close + 2;
  }

  if (code[close + 1]?.value === ':') {
    const ret = scanType({ allowPredicate: true, code, partners: ctx.partners, start: close + 2, text: ctx.text });

    if (ret !== undefined && code[ret.endIndex]?.value === '=>') {
      blankParameters({ close, ctx, isConstructor: false, open });
      ctx.blank(code[close + 1].start, ret.endOffset);

      return ret.endIndex + 1;
    }
  }

  return undefined;
}

/** @param {StripContext} ctx @param {number} at */
function isBinaryTypeOp(ctx, at) {
  const prev = ctx.code[at - 1];
  const next = ctx.code[at + 1];

  if (prev === undefined || next === undefined || !sameLine(ctx, at - 1, at) || (next.kind === 'punctuator' && [':', ',', ';', '}', ')'].includes(next.value))) {
    return false;
  }

  if (prev.kind === 'punctuator') {
    return VALUE_ENDS.has(prev.value);
  }

  return prev.kind !== 'identifier' || (!EXPR_KEYWORDS.has(prev.value) && !['async', 'function', 'get', 'set'].includes(prev.value));
}

/** @param {StripContext} ctx @param {number} at */
function isPostfixNonNull(ctx, at) {
  const prev = ctx.code[at - 1];

  if (prev === undefined || !sameLine(ctx, at - 1, at)) {
    return false;
  }

  if (prev.kind === 'punctuator') {
    if (prev.value === ')') {
      const open = ctx.partners.get(at - 1);
      const before = open === undefined ? undefined : ctx.code[open - 1];

      return !(before?.kind === 'identifier' && CONTROL_HEADS.has(before.value));
    }

    return prev.value === ']' || prev.value === '}';
  }

  return prev.kind !== 'identifier' || !EXPR_KEYWORDS.has(prev.value);
}
