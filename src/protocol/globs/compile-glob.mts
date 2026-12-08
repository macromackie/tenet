/** Compiling one glob of `governs` or `tenet.toml` into an expression, with the engine's checks first. */
import { buildGlobSource } from './build-glob-source.mts';
import { GlobError } from './glob-error.mts';
import { parseGlob } from './parse-glob.mts';

/** Input of `compileGlob`: the glob as written, for messages, and its pattern without a leading `!`. */
type CompileGlobInput = { readonly glob: string; readonly pattern: string };

/** The segments that name the current or the parent folder. */
const DOT_SEGMENTS: ReadonlySet<string> = new Set(['.', '..']);

/**
 * The expression of one glob over a path's bytes, as `isPathMatch` reads a path. Throws `GlobError` when the engine
 * refuses the glob: it is empty, starts with `/`, has a `.` or `..` segment, or does not parse.
 */
export function compileGlob({ glob, pattern }: CompileGlobInput): RegExp {
  const quoted = JSON.stringify(glob);
  const segments = pattern.split('/');

  const problems = [
    { isFound: pattern.length === 0, message: `the glob ${quoted} is empty` },
    { isFound: pattern.startsWith('/'), message: `the glob ${quoted} starts with \`/\`; globs are relative` },
    { isFound: segments.some((segment) => DOT_SEGMENTS.has(segment)), message: `the glob ${quoted} has a \`.\` or \`..\` segment` },
  ];

  const found = problems.find((problem) => problem.isFound);

  if (found !== undefined) {
    throw new GlobError({ message: found.message });
  }

  const tokens = parseGlob({ glob: pattern });
  const source = buildGlobSource({ tokens });

  return new RegExp(source, 'sv');
}
