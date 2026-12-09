/** Building fast path matchers for common validated globs, falling back to `protocol` for complex syntax. */
import { Option } from 'effect';
import { compileGlob, isPathMatch } from '../../../protocol/index.mts';
import type { PathMatcher } from '../types.mts';

/** Input of `buildPatternMatcher`. */
type BuildPatternMatcherInput = Readonly<{ pattern: string }>;

type PatternInput = Readonly<{ pattern: string }>;

const GLOB_META_PATTERN = /[*?\[\{\\]/v;
const DOUBLE_STAR_SUFFIX = '/**';
const DOUBLE_STAR_PREFIX = '**/';
const DOUBLE_STAR_WILD_PREFIX = '**/*';

function hasGlobMeta({ pattern }: PatternInput): boolean {
  return GLOB_META_PATTERN.test(pattern);
}

function buildPrefixStarMatcher({ pattern }: PatternInput): Option.Option<PathMatcher> {
  const marker = '/*';
  const index = pattern.indexOf(marker);

  if (index <= 0) {
    return Option.none();
  }

  const prefix = pattern.slice(0, index);
  const tail = pattern.slice(index + marker.length);

  if (hasGlobMeta({ pattern: prefix }) || hasGlobMeta({ pattern: tail }) || tail.includes('/')) {
    return Option.none();
  }

  const dirPrefix = `${prefix}/`;

  return Option.some(
    ({ path }) => path.startsWith(dirPrefix) && !path.includes('/', dirPrefix.length) && path.endsWith(tail),
  );
}

function buildTrailingDoubleStar({ pattern }: PatternInput): Option.Option<PathMatcher> {
  if (!pattern.endsWith(DOUBLE_STAR_SUFFIX)) {
    return Option.none();
  }

  const prefix = pattern.slice(0, -DOUBLE_STAR_SUFFIX.length);

  if (hasGlobMeta({ pattern: prefix })) {
    return Option.none();
  }

  const dirPrefix = `${prefix}/`;

  return Option.some(({ path }) => path.startsWith(dirPrefix));
}

function buildWildTailMatcher({ pattern }: PatternInput): Option.Option<PathMatcher> {
  if (!pattern.startsWith(DOUBLE_STAR_WILD_PREFIX)) {
    return Option.none();
  }

  const tail = pattern.slice(DOUBLE_STAR_WILD_PREFIX.length);

  if (hasGlobMeta({ pattern: tail }) || tail.includes('/')) {
    return Option.none();
  }

  return Option.some(({ path }) => tail.length === 0 || path.endsWith(tail));
}

function buildLeadingDoubleStar({ pattern }: PatternInput): Option.Option<PathMatcher> {
  const wildTail = buildWildTailMatcher({ pattern });

  if (Option.isSome(wildTail)) {
    return wildTail;
  }

  if (!pattern.startsWith(DOUBLE_STAR_PREFIX)) {
    return Option.none();
  }

  const suffix = pattern.slice(DOUBLE_STAR_PREFIX.length);

  if (hasGlobMeta({ pattern: suffix })) {
    return Option.none();
  }

  const slashSuffix = ['', suffix].join('/');

  return Option.some(({ path }) => path === suffix || path.endsWith(slashSuffix));
}

function buildFastMatcher({ pattern }: PatternInput): Option.Option<PathMatcher> {
  const trailing = buildTrailingDoubleStar({ pattern });

  if (Option.isSome(trailing)) {
    return trailing;
  }

  const leading = buildLeadingDoubleStar({ pattern });

  if (Option.isSome(leading)) {
    return leading;
  }

  return buildPrefixStarMatcher({ pattern });
}

/**
 * Compiles one validated glob pattern (without a leading `!`) into a fast `PathMatcher`, compiling complex glob
 * syntax (character classes, braces, `?`, escapes) once via `protocol`'s `compileGlob`.
 */
export function buildPatternMatcher({ pattern }: BuildPatternMatcherInput): PathMatcher {
  if (pattern === '**') {
    return () => true;
  }

  if (!hasGlobMeta({ pattern })) {
    return ({ path }) => path === pattern;
  }

  const fast = buildFastMatcher({ pattern });

  if (Option.isSome(fast)) {
    return fast.value;
  }

  const expression = compileGlob({ glob: pattern, pattern });
  const expressions = [expression];

  return ({ path }) => isPathMatch({ expressions, path });
}
