/** Validating and compiling `[[exempt]]` and `[[pack.exempt]]` rules from `tenet.toml`. */
import { Option, Result } from 'effect';
import { GlobError, isExempt } from '../../../protocol/index.mts';
import type { CompiledExemptions, Config, PackExempt, PathMatcher } from '../types.mts';
import { buildPatternMatcher } from './build-fast-matcher.mts';

/** Input of `compileExemptions`. */
type CompileExemptionsInput = Readonly<{ config: Config }>;

type ValidateGlobInput = Readonly<{ glob: string }>;
type ValidateGlobListInput = Readonly<{ globs: readonly string[] }>;
type GroupPackExemptsInput = Readonly<{ entries: readonly PackExempt[] }>;

type GroupedPackExempts = Readonly<{
  contractMatchers: ReadonlyMap<string, readonly PathMatcher[]>;
  packMatchers: readonly PathMatcher[];
}>;

function validateExemptGlob({ glob }: ValidateGlobInput): Result.Result<string, GlobError> {
  const checked = Result.try(() => isExempt({ exempt: [glob], path: '' }));

  if (Result.isFailure(checked)) {
    if (checked.failure instanceof GlobError) {
      return Result.fail(checked.failure);
    }

    const quoted = JSON.stringify(glob);
    const message = `the glob ${quoted} is not valid`;
    const fallback = new GlobError({ message });

    return Result.fail(fallback);
  }

  return Result.succeed(glob);
}

function validateGlobList({ globs }: ValidateGlobListInput): Result.Result<readonly string[], GlobError> {
  const valid: string[] = [];

  for (const glob of globs) {
    const checked = validateExemptGlob({ glob });

    if (Result.isFailure(checked)) {
      return Result.fail(checked.failure);
    }

    valid.push(checked.success);
  }

  return Result.succeed(valid);
}

function groupPackExempts({ entries }: GroupPackExemptsInput): GroupedPackExempts {
  const packMatchers: PathMatcher[] = [];
  const contractMatchers = new Map<string, readonly PathMatcher[]>();

  for (const entry of entries) {
    const matcher = buildPatternMatcher({ pattern: entry.path });

    if (Option.isNone(entry.contract)) {
      packMatchers.push(matcher);

      continue;
    }

    const existing = contractMatchers.get(entry.contract.value) ?? [];

    contractMatchers.set(entry.contract.value, [...existing, matcher]);
  }

  return { contractMatchers, packMatchers };
}

function readPackEntries({ config }: CompileExemptionsInput): readonly PackExempt[] {
  if (Option.isSome(config.pack)) {
    return config.pack.value.exempt;
  }

  return [];
}

/** Compiles `[[exempt]]` and `[[pack.exempt]]` paths from `config`, failing with `GlobError` on any invalid glob. */
export function compileExemptions({ config }: CompileExemptionsInput): Result.Result<CompiledExemptions, GlobError> {
  const packEntries = readPackEntries({ config });
  const rawPaths = config.exempt.map((entry) => entry.path);
  const rawPackPaths = packEntries.map((entry) => entry.path);
  const allGlobs = [...rawPaths, ...rawPackPaths];
  const validated = validateGlobList({ globs: allGlobs });

  if (Result.isFailure(validated)) {
    return Result.fail(validated.failure);
  }

  const pathMatchers = rawPaths.map((pattern) => buildPatternMatcher({ pattern }));
  const grouped = groupPackExempts({ entries: packEntries });

  return Result.succeed({
    contractMatchers: grouped.contractMatchers,
    packMatchers: grouped.packMatchers,
    pathMatchers,
  });
}
