/** The `governs` rules of a contract, as the engine applies them. */
import { compileGlob } from './compile-glob.mts';
import { GlobError, NO_GLOB } from './glob-error.mts';
import { isPathMatch } from './match-path.mts';

/** Input of `isGoverned`: the `governs` globs, and a path relative to the contract's scope. */
type IsGovernedInput = { readonly governs: readonly string[]; readonly path: string };

/** One compiled inclusion and the glob it came from. */
type Inclusion = { readonly expression: RegExp; readonly glob: string };

type HasContractsSegmentInput = { readonly text: string };
type SelectInclusionsInput = { readonly included: readonly Inclusion[]; readonly path: string };

/** The folder that holds contracts. A path in it is governed only by a glob that names it. */
const CONTRACTS_DIRECTORY = '.contracts';
const EXCLUSION = '!';
const EVERYTHING = '**';

function hasContractsSegment({ text }: HasContractsSegmentInput): boolean {
  return text.split('/').includes(CONTRACTS_DIRECTORY);
}

/** The inclusions that may include the path. A list with no inclusion includes every path outside `.contracts`. */
function selectInclusions({ included, path }: SelectInclusionsInput): readonly RegExp[] {
  if (hasContractsSegment({ text: path })) {
    const naming = included.filter(({ glob }) => hasContractsSegment({ text: glob }));

    return naming.map(({ expression }) => expression);
  }

  if (included.length === 0) {
    return [compileGlob({ glob: EVERYTHING, pattern: EVERYTHING })];
  }

  return included.map(({ expression }) => expression);
}

/**
 * Tells whether `governs` governs the path: an inclusion matches it and no `!` exclusion does. With exclusions only,
 * every path is included. A path under a `.contracts` folder is included only by an inclusion that names `.contracts`
 * as a whole segment. Throws `GlobError` when the list is empty or the engine refuses one of its globs.
 */
export function isGoverned({ governs, path }: IsGovernedInput): boolean {
  if (governs.length === 0) {
    throw new GlobError({ message: NO_GLOB });
  }

  const exclusions = governs.filter((glob) => glob.startsWith(EXCLUSION));
  const inclusions = governs.filter((glob) => !glob.startsWith(EXCLUSION));

  const excluded = exclusions.map((glob) => {
    const pattern = glob.slice(EXCLUSION.length);

    return compileGlob({ glob, pattern });
  });

  const included = inclusions.map((glob) => ({ expression: compileGlob({ glob, pattern: glob }), glob }));
  const candidates = selectInclusions({ included, path });

  return isPathMatch({ expressions: candidates, path }) && !isPathMatch({ expressions: excluded, path });
}
