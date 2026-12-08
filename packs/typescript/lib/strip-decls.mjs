/**
 * Top-level declaration blanking for `strip-ts.mjs`: `import`, `export`, `declare`,
 * `interface`, `type`, `enum`, and `namespace`/`module`.
 */
import { scanAngle, scanType } from './scan-type.mjs';
import {
  findTopLevelToken,
  handleFunction,
  sameLine,
  skipStatementEnd,
  syntaxError,
} from './strip-callable.mjs';
import { handleClass } from './strip-class.mjs';

/** @typedef {import('./strip-callable.mjs').StripContext} StripContext */

const AMBIENT_FOLLOWERS = new Set(['abstract', 'async', 'class', 'const', 'enum', 'function', 'global', 'interface', 'let', 'module', 'namespace', 'type', 'var']);
const TYPE_ONLY_HEADS = new Set(['declare', 'export', 'import', 'interface', 'module', 'namespace', 'type']);

/**
 * Handle an `export` statement or declaration.
 * @param {{ at: number, ctx: StripContext, end: number }} input
 * @returns {number | undefined}
 */
export function handleExport({ at, ctx, end }) {
  const { code } = ctx;
  const next = code[at + 1];

  if (next === undefined) {
    return undefined;
  }

  if (next.kind === 'punctuator' && next.value === '=') {
    throw syntaxError({ code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX', message: 'TypeScript export assignment is not supported in strip-only mode' });
  }

  if (next.kind === 'identifier' && next.value === 'as' && code[at + 2]?.value === 'namespace') {
    const stop = skipStatementEnd(ctx, at + 3, end);

    ctx.blank(code[at].start, code[stop - 1].end);

    return stop;
  }

  if (next.kind === 'identifier' && next.value === 'type' && (code[at + 2]?.value === '{' || code[at + 2]?.value === '*')) {
    const stop = skipStatementEnd(ctx, at + 2, end);

    ctx.blank(code[at].start, code[stop - 1].end);

    return stop;
  }

  if (next.kind === 'punctuator' && next.value === '{') {
    const close = ctx.partners.get(at + 1);

    if (close !== undefined) {
      blankInlineTypeSpecifiers(ctx, at + 1, close);

      return close + 1;
    }
  }

  if (next.kind === 'identifier' && next.value === 'import') {
    return handleImport({ at: at + 1, ctx, end, exportStart: code[at].start });
  }

  const inner = next.value === 'default' ? at + 2 : at + 1;

  return inner < end ? handleDeclaration({ at: inner, ctx, declStart: code[at].start, end }) : undefined;
}

/**
 * Handle `import type`, `import x =`, and inline `type` import specifiers.
 * @param {{ at: number, ctx: StripContext, end: number, exportStart: number | undefined }} input
 * @returns {number | undefined}
 */
export function handleImport({ at, ctx, end, exportStart }) {
  const { code } = ctx;
  const next = code[at + 1];

  if (next === undefined || next.value === '(' || next.value === '.') {
    return undefined;
  }

  if (next.kind === 'identifier' && code[at + 2]?.value === '=') {
    throw syntaxError({ code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX', message: 'TypeScript import equals is not supported in strip-only mode' });
  }

  const isImportType =
    next.kind === 'identifier' &&
    next.value === 'type' &&
    code[at + 2] !== undefined &&
    (code[at + 2].value === '{' ||
      code[at + 2].value === '*' ||
      (code[at + 2].kind === 'identifier' && code[at + 2].value !== 'from' && code[at + 3]?.value === 'from'));

  if (isImportType) {
    const stop = skipStatementEnd(ctx, at + 2, end);

    ctx.blank(exportStart ?? code[at].start, code[stop - 1].end);

    return stop;
  }

  for (let cursor = at + 1; cursor < end && code[cursor].value !== ';' && code[cursor].value !== 'from'; cursor += 1) {
    if (code[cursor].value === '{') {
      const close = ctx.partners.get(cursor);

      if (close !== undefined) {
        blankInlineTypeSpecifiers(ctx, cursor, close);

        return close + 1;
      }
    }
  }

  return undefined;
}

/** @param {StripContext} ctx @param {number} open @param {number} close */
function blankInlineTypeSpecifiers(ctx, open, close) {
  const { code } = ctx;
  let at = open + 1;

  while (at < close) {
    const start = at;

    while (at < close && code[at].value !== ',') {
      at += 1;
    }

    const isType =
      code[start]?.kind === 'identifier' &&
      code[start].value === 'type' &&
      start + 1 < at &&
      (code[start + 1].value !== 'as' || code[start + 2]?.value === 'as');

    if (isType) {
      ctx.blank(code[start].start, code[at]?.value === ',' ? code[at].end : code[at - 1].end);
    }

    at += 1;
  }
}

/**
 * Handle `declare`, `interface`, `type`, `enum`, `namespace`/`module`, `class`, and `function`.
 * @param {{ at: number, ctx: StripContext, declStart: number, end: number }} input
 * @returns {number | undefined}
 */
export function handleDeclaration({ at, ctx, declStart, end }) {
  const { code } = ctx;
  const token = code[at];
  const next = code[at + 1];

  if (token.kind !== 'identifier') {
    return undefined;
  }

  if (token.value === 'declare' && next?.kind === 'identifier' && AMBIENT_FOLLOWERS.has(next.value) && sameLine(ctx, at, at + 1)) {
    return blankAmbient({ at, ctx, declStart, end });
  }

  if (token.value === 'interface' && next?.kind === 'identifier' && sameLine(ctx, at, at + 1)) {
    const open = findTopLevelToken(ctx, at + 2, end, '{');

    if (open !== undefined) {
      const close = ctx.partners.get(open) ?? open;

      ctx.blank(declStart, code[close].end);

      return close + 1;
    }
  }

  if (token.value === 'type' && next?.kind === 'identifier' && sameLine(ctx, at, at + 1)) {
    return blankTypeAlias({ at, ctx, declStart });
  }

  if ((token.value === 'enum' && next?.kind === 'identifier' && code[at + 2]?.value === '{') || (token.value === 'const' && next?.value === 'enum' && code[at + 2]?.kind === 'identifier' && code[at + 3]?.value === '{')) {
    throw syntaxError({ code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX', message: 'TypeScript enum is not supported in strip-only mode' });
  }

  if ((token.value === 'namespace' || token.value === 'module') && next?.kind === 'identifier' && sameLine(ctx, at, at + 1)) {
    return handleNamespace({ at, ctx, declStart, end });
  }

  if (token.value === 'abstract' && next?.value === 'class' && sameLine(ctx, at, at + 1)) {
    ctx.blank(token.start, token.end);

    return handleClass({ at: at + 1, ctx, end });
  }

  if (token.value === 'class') {
    return handleClass({ at, ctx, end });
  }

  if (token.value === 'async' && next?.value === 'function' && sameLine(ctx, at, at + 1)) {
    return handleFunction({ at: at + 1, ctx, declStart });
  }

  if (token.value === 'function') {
    return handleFunction({ at, ctx, declStart });
  }

  return undefined;
}

/** @param {{ at: number, ctx: StripContext, declStart: number }} input */
function blankTypeAlias({ at, ctx, declStart }) {
  const { code } = ctx;
  const angle = code[at + 2]?.value === '<' ? scanAngle({ code, partners: ctx.partners, start: at + 2 }) : undefined;
  const eq = angle === undefined ? at + 2 : angle.endIndex;

  if (code[eq]?.value !== '=') {
    return undefined;
  }

  const span = scanType({ code, partners: ctx.partners, start: eq + 1, text: ctx.text });

  if (span === undefined) {
    return undefined;
  }

  const hasSemi = code[span.endIndex]?.value === ';';

  ctx.blank(declStart, hasSemi ? code[span.endIndex].end : span.endOffset);

  return hasSemi ? span.endIndex + 1 : span.endIndex;
}

/** @param {{ at: number, ctx: StripContext, declStart: number, end: number }} input */
function blankAmbient({ at, ctx, declStart, end }) {
  const { code } = ctx;
  let cursor = at + 1;

  if ((code[cursor]?.value === 'const' && code[cursor + 1]?.value === 'enum') || (code[cursor]?.value === 'abstract' && code[cursor + 1]?.value === 'class')) {
    cursor += 1;
  }

  if (['class', 'enum', 'global', 'interface', 'module', 'namespace'].includes(code[cursor]?.value ?? '')) {
    const open = findTopLevelToken(ctx, cursor + 1, end, '{');
    const semi = findTopLevelToken(ctx, cursor + 1, end, ';');

    if (open !== undefined && (semi === undefined || open < semi)) {
      const close = ctx.partners.get(open) ?? open;

      ctx.blank(declStart, code[close].end);

      return close + 1;
    }
  }

  const stop = skipStatementEnd(ctx, cursor + 1, end);

  ctx.blank(declStart, code[stop - 1].end);

  return stop;
}

/** @param {{ at: number, ctx: StripContext, declStart: number, end: number }} input */
function handleNamespace({ at, ctx, declStart, end }) {
  const { code } = ctx;
  let cursor = at + 2;

  while (code[cursor]?.value === '.' && code[cursor + 1]?.kind === 'identifier') {
    cursor += 2;
  }

  if (code[cursor]?.value !== '{') {
    return undefined;
  }

  const close = ctx.partners.get(cursor) ?? cursor;

  if (isTypeOnlyNamespace(ctx, cursor + 1, close)) {
    ctx.blank(declStart, code[close].end);

    return close + 1;
  }

  const kind = code[at].value === 'module' ? 'TypeScript `module`' : 'TypeScript namespace';

  throw syntaxError({ code: 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX', message: `${kind} with runtime code is not supported in strip-only mode` });
}

/** @param {StripContext} ctx @param {number} start @param {number} end */
function isTypeOnlyNamespace(ctx, start, end) {
  const { code } = ctx;
  let at = start;

  while (at < end) {
    if (code[at].value === ';') {
      at += 1;
      continue;
    }

    const head = code[at].value === 'export' ? at + 1 : at;
    const token = code[head];

    if (token?.kind !== 'identifier' || !TYPE_ONLY_HEADS.has(token.value) || ((token.value === 'import' || token.value === 'export') && code[head + 1]?.value !== 'type')) {
      return false;
    }

    if (token.value === 'namespace' || token.value === 'module') {
      const open = findTopLevelToken(ctx, head + 1, end, '{');

      if (open === undefined || !isTypeOnlyNamespace(ctx, open + 1, ctx.partners.get(open) ?? open)) {
        return false;
      }

      at = (ctx.partners.get(open) ?? open) + 1;
      continue;
    }

    const open = ['declare', 'interface'].includes(token.value) ? findTopLevelToken(ctx, head + 1, end, '{') : undefined;
    const semi = findTopLevelToken(ctx, head + 1, end, ';');

    at = open !== undefined && (semi === undefined || open < semi) ? (ctx.partners.get(open) ?? open) + 1 : skipStatementEnd(ctx, head + 1, end);
  }

  return true;
}
