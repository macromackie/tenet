/** Validating and compiling a contract's `governs` glob list. */
import { Result } from 'effect';
import { GlobError, listGovernsProblems } from '../../../protocol/index.mts';
import type { CompiledGoverns } from '../types.mts';
import { buildPatternMatcher } from './build-fast-matcher.mts';
import { isUnderContracts } from './is-under-contracts.mts';

/** Input of `compileGoverns`. */
type CompileGovernsInput = Readonly<{ globs: readonly string[] }>;

function buildCompiledGoverns({ globs }: CompileGovernsInput): CompiledGoverns {
  const exclusions = globs.filter((glob) => glob.startsWith('!'));
  const inclusions = globs.filter((glob) => !glob.startsWith('!'));

  const excludeMatchers = exclusions.map((glob) => {
    const pattern = glob.slice(1);

    return buildPatternMatcher({ pattern });
  });

  const includeMatchers = inclusions.map((glob) => buildPatternMatcher({ pattern: glob }));

  const contractsMatchers = inclusions
    .filter((glob) => isUnderContracts({ path: glob }))
    .map((glob) => buildPatternMatcher({ pattern: glob }));

  return {
    contractsMatchers,
    excludeMatchers,
    globs: [...globs],
    hasInclusions: inclusions.length > 0,
    includeMatchers,
  };
}

/** Validates `governs` globs or returns the first `GlobError` describing why a glob is refused. */
export function compileGoverns({ globs }: CompileGovernsInput): Result.Result<CompiledGoverns, GlobError> {
  const problems = listGovernsProblems({ governs: globs });
  const first = problems[0];

  if (first !== undefined) {
    const error = new GlobError({ message: first });

    return Result.fail(error);
  }

  const compiled = buildCompiledGoverns({ globs });

  return Result.succeed(compiled);
}
