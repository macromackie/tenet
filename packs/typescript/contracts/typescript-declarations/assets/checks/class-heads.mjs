/** The classes of a source: where each head and body sit in its code tokens. */

/**
 * One class. Indexes point into `source.code`. `open` and `close` are the braces of the body,
 * `heritage` is the token range after `extends`, or undefined, and `name` is the class name
 * or an empty string for an anonymous class.
 * @typedef {{ readonly close: number, readonly heritage: { readonly end: number, readonly start: number } | undefined, readonly index: number, readonly name: string, readonly open: number }} ClassHead
 */

/**
 * Every class of one source, in source order, nested classes included.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly ClassHead[]}
 */
export function listClasses({ source }) {
  const { code, partners } = source;
  const classes = [];

  for (const [index, token] of code.entries()) {
    const next = code[index + 1];
    const isClass = token.value === 'class' && token.kind === 'identifier' && code[index - 1]?.value !== '.';
    const isHead = next !== undefined && (next.kind === 'identifier' || next.value === '{');

    if (!isClass || !isHead) {
      continue;
    }

    const named = next.value !== 'extends' && next.value !== '{';
    let at = index + (named ? 2 : 1);
    let heritage;

    if (code[at]?.value === 'extends') {
      heritage = { end: at, start: at + 1 };
    }

    while (at < code.length && code[at]?.value !== '{') {
      const mate = partners.get(at);

      at = mate !== undefined && mate > at ? mate + 1 : at + 1;
    }

    const close = partners.get(at);

    if (close !== undefined) {
      classes.push({ close, heritage: heritage === undefined ? undefined : { end: at, start: heritage.start }, index, name: named ? (next.value) : '', open: at });
    }
  }

  return classes;
}
