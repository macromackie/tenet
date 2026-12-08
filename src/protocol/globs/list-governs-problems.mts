/** The reasons the engine would refuse a `governs` list. */
import { Option, Result } from 'effect';
import { GlobError, NO_GLOB } from './glob-error.mts';
import { isGoverned } from './is-governed.mts';

/** Input of `listGovernsProblems`: the `governs` globs of a contract. */
type ListGovernsProblemsInput = { readonly governs: readonly string[] };

type ReadProblemInput = { readonly glob: string };

function readProblem({ glob }: ReadProblemInput): Option.Option<string> {
  const checked = Result.try(() => isGoverned({ governs: [glob], path: '' }));

  // A `GlobError` is the refusal; anything else is thrown again.
  if (Result.isFailure(checked) && checked.failure instanceof GlobError) {
    return Option.some(checked.failure.message);
  }

  Result.getOrThrow(checked);

  return Option.none();
}

/** Each reason the engine refuses the list, one sentence each, or nothing when it accepts every glob. */
export function listGovernsProblems({ governs }: ListGovernsProblemsInput): readonly string[] {
  if (governs.length === 0) {
    return [NO_GLOB];
  }

  const problems = governs.map((glob) => readProblem({ glob }));

  return problems.filter((problem) => Option.isSome(problem)).map((problem) => problem.value);
}
