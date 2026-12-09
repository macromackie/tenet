/** Matching a path against compiled globs. */

const ENCODER = new TextEncoder();

/** Input of `isPathMatch`: expressions from `compileGlob`, and a path relative to their base. */
type IsPathMatchInput = { readonly expressions: readonly RegExp[]; readonly path: string };

/** Tells whether some expression matches the path. The path is read as its UTF-8 bytes, one character each. */
export function isPathMatch({ expressions, path }: IsPathMatchInput): boolean {
  const bytes = [...ENCODER.encode(path)];
  const text = bytes.map((byte) => String.fromCodePoint(byte)).join('');

  return expressions.some((expression) => expression.test(text));
}
