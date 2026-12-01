/**
 * The JSX part of the tokenizer. It scans one element, its attributes and children, and hands
 * each `{...}` expression back to the code scanner. It also writes the mask: a same-length copy
 * of the text in which the element reads as a plain expression, so the type stripper accepts it.
 */

const TAG_NAME = /[$_\p{ID_Start}][$\-.:\p{ID_Continue}]*/uy;
const ATTRIBUTE_NAME = /[$_\p{ID_Start}][$\-:\p{ID_Continue}]*/uy;
const SPACE = /[\s﻿]*/uy;

/** The token kinds that only JSX produces. Type stripping never erases them. */
export const JSX_KINDS = new Set(['jsx', 'jsx-attribute', 'jsx-string', 'jsx-tag', 'jsx-text']);

/**
 * @typedef {{ readonly fail: (input: { message: string, offset: number }) => never, readonly mask: string[] | undefined, readonly push: (input: { end: number, kind: string, position: number }) => number, readonly scanCode: (input: { position: number }) => number, readonly state: { readonly braces: string[], readonly text: string, readonly tokens: readonly { readonly kind: string, readonly value: string }[] } }} JsxScanner
 */

/**
 * Tell whether a `<` at `position` may open an element: it is followed by a name or `>`, and
 * does not start a generic parameter list such as `<T,>` or `<T extends U>`.
 * @param {{ position: number, text: string }} input
 * @returns {boolean}
 */
export function opensElement({ position, text }) {
  const rest = text.slice(position + 1, position + 80);

  return /^(?:>|[$_\p{ID_Start}])/u.test(rest) && !/^[$_\p{ID_Start}][$\p{ID_Continue}]*\s*(?:,|extends\s)/u.test(rest);
}

/**
 * Scan one element that starts with `<` at `position` and return where it ends. The outermost
 * element of an expression writes `0` into the mask, so the masked text stays an expression.
 * @param {{ nested: boolean, position: number, scanner: JsxScanner }} input
 * @returns {number}
 */
export function scanElement({ nested, position, scanner }) {
  const open = emit({ end: position + 1, kind: 'jsx', position, scanner });

  if (!nested) {
    writeMask({ at: position, character: '0', scanner });
  }

  const name = scanName({ pattern: TAG_NAME, position: skipSpace({ position: open, scanner }), scanner });
  const afterName = scanner.state.text[name.end] === '<' ? scanTypeArguments({ position: name.end, scanner }) : name.end;
  const afterTag = scanAttributes({ position: afterName, scanner });

  if (scanner.state.text.startsWith('/>', afterTag)) {
    return emit({ end: afterTag + 2, kind: 'jsx', position: afterTag, scanner });
  }

  const childStart = emit({ end: afterTag + 1, kind: 'jsx', position: afterTag, scanner });

  return scanChildren({ name: name.value, position: childStart, scanner });
}

/**
 * Scan the type arguments of a generic element, such as `<Select<Option>`, as code tokens. They
 * are types, so the mask blanks them and type stripping marks their tokens blank.
 * @param {{ position: number, scanner: JsxScanner }} input
 * @returns {number}
 */
function scanTypeArguments({ position, scanner }) {
  const { text, tokens } = scanner.state;
  let depth = 0;
  let index = position;

  do {
    const count = tokens.length;

    index = scanner.scanCode({ position: index });

    const token = tokens.length > count ? tokens.at(-1) : undefined;

    if (index >= text.length) {
      scanner.fail({ message: 'unterminated JSX type arguments', offset: position });
    }

    if (token?.kind === 'punctuator' && /^<+$/u.test(token.value)) {
      depth += token.value.length;
    } else if (token?.kind === 'punctuator' && /^>+$/u.test(token.value)) {
      depth -= token.value.length;
    }
  } while (depth > 0);

  for (let at = position; at < index; at += 1) {
    if (text[at] !== '\n') {
      writeMask({ at, character: ' ', scanner });
    }
  }

  return index;
}

/**
 * Scan the attributes of an opening tag, up to its `>` or `/>`.
 * @param {{ position: number, scanner: JsxScanner }} input
 * @returns {number}
 */
function scanAttributes({ position, scanner }) {
  const { text } = scanner.state;
  let index = skipSpace({ position, scanner });

  while (text[index] !== '>' && !text.startsWith('/>', index)) {
    if (text[index] === '{') {
      index = scanContainer({ position: index, scanner });
    } else {
      const attribute = scanName({ kind: 'jsx-attribute', pattern: ATTRIBUTE_NAME, position: index, scanner });

      index = skipSpace({ position: attribute.end, scanner });

      if (text[index] === '=') {
        index = scanValue({ position: skipSpace({ position: emit({ end: index + 1, kind: 'jsx', position: index, scanner }), scanner }), scanner });
      }
    }

    index = skipSpace({ position: index, scanner });
  }

  return index;
}

/**
 * Scan one attribute value: a quoted string, an expression container or an element.
 * @param {{ position: number, scanner: JsxScanner }} input
 * @returns {number}
 */
function scanValue({ position, scanner }) {
  const { text } = scanner.state;
  const quote = text[position];

  if (quote === '"' || quote === "'") {
    const close = text.indexOf(quote, position + 1);

    if (close === -1) {
      scanner.fail({ message: 'unterminated JSX attribute string', offset: position });
    }

    return emit({ end: close + 1, kind: 'jsx-string', position, scanner });
  }

  if (quote === '{') {
    return scanContainer({ position, scanner });
  }

  if (quote === '<') {
    return scanElement({ nested: true, position, scanner });
  }

  return scanner.fail({ message: 'expected a JSX attribute value', offset: position });
}

/**
 * Scan the children of an element up to and including its closing tag.
 * @param {{ name: string, position: number, scanner: JsxScanner }} input
 * @returns {number}
 */
function scanChildren({ name, position, scanner }) {
  const { text } = scanner.state;
  let index = position;

  while (index < text.length) {
    if (text.startsWith('</', index)) {
      return scanClosing({ name, position: index, scanner });
    }

    if (text[index] === '<') {
      index = scanElement({ nested: true, position: index, scanner });
    } else if (text[index] === '{') {
      index = scanContainer({ position: index, scanner });
    } else {
      index = scanText({ position: index, scanner });
    }
  }

  return scanner.fail({ message: `unclosed JSX element ${JSON.stringify(name)}`, offset: position });
}

/**
 * Scan a closing tag and require it to name the element it closes.
 * @param {{ name: string, position: number, scanner: JsxScanner }} input
 * @returns {number}
 */
function scanClosing({ name, position, scanner }) {
  const { text } = scanner.state;
  const after = skipSpace({ position: emit({ end: position + 2, kind: 'jsx', position, scanner }), scanner });
  const closing = scanName({ pattern: TAG_NAME, position: after, scanner });
  const end = skipSpace({ position: closing.end, scanner });

  if (closing.value !== name || text[end] !== '>') {
    scanner.fail({ message: `JSX closing tag does not match ${JSON.stringify(name)}`, offset: position });
  }

  return emit({ end: end + 1, kind: 'jsx', position: end, scanner });
}

/**
 * Scan a run of JSX text as one token without its surrounding white space.
 * @param {{ position: number, scanner: JsxScanner }} input
 * @returns {number}
 */
function scanText({ position, scanner }) {
  const { text } = scanner.state;
  let end = position;

  while (end < text.length && text[end] !== '<' && text[end] !== '{') {
    end += 1;
  }

  const value = text.slice(position, end);
  const start = position + (value.length - value.trimStart().length);
  const stop = end - (value.length - value.trimEnd().length);

  if (stop > start) {
    emit({ end: stop, kind: 'jsx-text', position: start, scanner });
  }

  return end;
}

/**
 * Scan a `{...}` expression container with the code scanner. The braces stay code tokens, and
 * the mask turns them into parentheses so the expression is kept for type stripping.
 * @param {{ position: number, scanner: JsxScanner }} input
 * @returns {number}
 */
function scanContainer({ position, scanner }) {
  const { braces, text } = scanner.state;
  const depth = braces.length;
  let index = scanner.push({ end: position + 1, kind: 'punctuator', position });

  braces.push('jsx');

  while (!(text[index] === '}' && braces.length === depth + 1)) {
    if (index >= text.length) {
      scanner.fail({ message: 'unterminated JSX expression', offset: position });
    }

    index = scanner.scanCode({ position: index });
  }

  braces.pop();
  writeMask({ at: position, character: '(', scanner });
  writeMask({ at: index, character: ')', scanner });

  return scanner.push({ end: index + 1, kind: 'punctuator', position: index });
}

/**
 * Scan a tag or attribute name. A fragment has an empty tag name.
 * @param {{ kind?: string, pattern: RegExp, position: number, scanner: JsxScanner }} input
 * @returns {{ end: number, value: string }}
 */
function scanName({ kind = 'jsx-tag', pattern, position, scanner }) {
  pattern.lastIndex = position;

  if (!pattern.test(scanner.state.text)) {
    if (kind === 'jsx-tag') {
      return { end: position, value: '' };
    }

    scanner.fail({ message: 'expected a JSX attribute name', offset: position });
  }

  const end = pattern.lastIndex;

  emit({ end, kind, position, scanner });

  return { end, value: scanner.state.text.slice(position, end) };
}

/**
 * Push one JSX token and blank it in the mask, keeping line breaks.
 * @param {{ end: number, kind: string, position: number, scanner: JsxScanner }} input
 * @returns {number}
 */
function emit({ end, kind, position, scanner }) {
  for (let index = position; index < end; index += 1) {
    if (scanner.state.text[index] !== '\n') {
      writeMask({ at: index, character: ' ', scanner });
    }
  }

  return scanner.push({ end, kind, position });
}

/**
 * Skip white space and comments inside a tag. Comments become comment tokens.
 * @param {{ position: number, scanner: JsxScanner }} input
 * @returns {number}
 */
function skipSpace({ position, scanner }) {
  const { text } = scanner.state;
  let index = position;

  for (;;) {
    SPACE.lastIndex = index;
    SPACE.test(text);
    index = SPACE.lastIndex;

    if (!text.startsWith('//', index) && !text.startsWith('/*', index)) {
      return index;
    }

    index = scanner.scanCode({ position: index });
  }
}

/**
 * Write one character of the mask, when a mask is kept.
 * @param {{ at: number, character: string, scanner: JsxScanner }} input
 */
function writeMask({ at, character, scanner }) {
  if (scanner.mask !== undefined) {
    scanner.mask[at] = character;
  }
}
