/** The opening tags of a source and their attributes, read from its JSX tokens. */

/**
 * One attribute of an opening tag. Indexes point into `source.code`. `kind` is `string` for a
 * quoted value, `expression` for `{...}`, `spread` for `{...value}` and `bare` for no value.
 * `start` and `end` are the first and last token of the value: the quote, or the two braces.
 * @typedef {{ readonly end: number, readonly kind: 'bare' | 'expression' | 'spread' | 'string', readonly name: string, readonly nameIndex: number, readonly start: number }} Attribute
 */

/**
 * One opening tag: the `<` token, the tag name, and its attributes.
 * @typedef {{ readonly attributes: readonly Attribute[], readonly index: number, readonly name: string }} OpeningTag
 */

/**
 * Every opening tag of a source with a name, such as `<div className="a">` or `<Item />`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly OpeningTag[]}
 */
export function listOpeningTags({ source }) {
  const { code, partners } = source;
  const tags = [];

  for (const [index, token] of code.entries()) {
    if (token.kind !== 'jsx' || token.value !== '<' || code[index + 1]?.kind !== 'jsx-tag') {
      continue;
    }

    const attributes = [];
    let at = index + 2;

    while (at < code.length && code[at]?.kind !== 'jsx') {
      const current = code[at];

      if (current?.value === '{') {
        const close = partners.get(at) ?? at;

        attributes.push({ end: close, kind: 'spread', name: '', nameIndex: at, start: at });
        at = close + 1;
      } else if (current?.kind === 'jsx-attribute' && code[at + 1]?.kind === 'jsx' && code[at + 1]?.value === '=') {
        const start = at + 2;
        const isString = code[start]?.kind === 'jsx-string';
        const end = isString ? start : (partners.get(start) ?? start);

        attributes.push({ end, kind: isString ? 'string' : 'expression', name: current.value, nameIndex: at, start });
        at = end + 1;
      } else if (current?.kind === 'jsx-attribute') {
        attributes.push({ end: at, kind: 'bare', name: current.value, nameIndex: at, start: at });
        at += 1;
      } else {
        at += 1;
      }
    }

    tags.push({ attributes, index, name: code[index + 1]?.value ?? '' });
  }

  return tags;
}
