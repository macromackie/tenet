/** Matching a path against compiled globs. */

/** Input of `isPathMatch`: expressions from `compileGlob`, and a path relative to their base. */
type IsPathMatchInput = { readonly expressions: readonly RegExp[]; readonly path: string };

/** Tells whether some expression matches the path. The path is read as its UTF-8 bytes, one character each. */
export function isPathMatch({ expressions, path }: IsPathMatchInput): boolean {
  const encoder = new TextEncoder();
  const bytes = [...encoder.encode(path)];
  const text = bytes.map((byte) => String.fromCodePoint(byte)).join('');

  return expressions.some((expression) => expression.test(text));
}
