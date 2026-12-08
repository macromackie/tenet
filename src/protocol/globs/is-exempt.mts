/** The exemptions of `tenet.toml`, as the engine applies them. */
import { compileGlob } from './compile-glob.mts';
import { isPathMatch } from './match-path.mts';

/** Input of `isExempt`: the `path` globs of `[[exempt]]` or `[[pack.exempt]]`, and a path relative to the project root. */
type IsExemptInput = { readonly exempt: readonly string[]; readonly path: string };

/**
 * Tells whether some exempt glob matches the path. An exemption has no `!` exclusion and no `.contracts` rule: a `!`
 * is a plain character. Throws `GlobError` when the engine refuses a glob.
 */
export function isExempt({ exempt, path }: IsExemptInput): boolean {
  const expressions = exempt.map((glob) => compileGlob({ glob, pattern: glob }));

  return isPathMatch({ expressions, path });
}
