import { Option } from 'effect';

/** Every tree sits in the contract's `assets/cases/` folder. */
const CASES_DIRECTORY = 'cases';

/** A tree names a folder inside `cases/`, so it has the `cases` segment and at least one more. */
const MIN_SEGMENTS = 2;

/** Input of `readTreeSegments`: a case's `tree`, relative to its contract's `assets/`. */
type ReadTreeSegmentsInput = Readonly<{ tree: string }>;

/**
 * The segments of a tree name without empty and `.` ones, or none when the tree does not name a folder under
 * `cases/` or climbs with `..`. The runner refuses such a tree, and the cases hash leaves it out.
 */
export function readTreeSegments({ tree }: ReadTreeSegmentsInput): Option.Option<readonly string[]> {
  const segments = tree.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  const isInCases = segments.length >= MIN_SEGMENTS && segments.at(0) === CASES_DIRECTORY;

  if (!isInCases || segments.includes('..')) {
    return Option.none();
  }

  return Option.some(segments);
}
