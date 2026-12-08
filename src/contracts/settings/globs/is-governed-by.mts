/** Matching a scope-relative path against compiled `governs` globs. */
import type { CompiledGoverns, PathMatcher } from '../types.mts';
import { isUnderContracts } from './is-under-contracts.mts';

/** Input of `isGovernedBy`. */
type IsGovernedByInput = Readonly<{ governs: CompiledGoverns; path: string }>;

type MatchesAnyInput = Readonly<{ matchers: readonly PathMatcher[]; path: string }>;

function isMatchedByAny({ matchers, path }: MatchesAnyInput): boolean {
  return matchers.some((match) => match({ path }));
}

/** Tells whether the scope-relative `path` is governed by `governs`. */
export function isGovernedBy({ governs, path }: IsGovernedByInput): boolean {
  if (isUnderContracts({ path })) {
    const isIncluded = isMatchedByAny({ matchers: governs.contractsMatchers, path });

    return isIncluded && !isMatchedByAny({ matchers: governs.excludeMatchers, path });
  }

  if (governs.hasInclusions && !isMatchedByAny({ matchers: governs.includeMatchers, path })) {
    return false;
  }

  return !isMatchedByAny({ matchers: governs.excludeMatchers, path });
}
