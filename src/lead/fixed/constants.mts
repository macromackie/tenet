/** The sentences, bounds and scripts of the fixed contracts. */

/** The clause of `fixed-suite`. */
export const SUITE_SENTENCE = 'The fixed suite passes.';

/** The clause of `fixed-surface`. */
export const SURFACE_SENTENCE = 'No existing name or path in the fixed surface changes.';

/** The most paths or names one surface check passes as arguments. */
export const MAX_CHECK_ARGUMENTS = 1_000;

/** The shortest name the surface keeps. Shorter words are too common to mean an interface. */
export const MIN_NAME_LENGTH = 3;

/** A name the surface keeps appears in at least this many surface files at the start of the run. */
export const MIN_NAME_FILES = 2;

/** Fails, naming each one, when a listed path no longer exists. The paths follow as arguments. */
export const PATHS_SCRIPT = 'missing=0; for p in "$@"; do if [ ! -e "$p" ]; then echo "missing path: $p"; missing=1; fi; done; exit $missing';

/** The most files one name check reads. */
export const MAX_CHECK_FILES = 100;

/**
 * Fails, naming each one, when a name is no longer a word of a file it was a word of. The arguments come in pairs: a
 * path, then the names of that file separated by spaces. Words are read in the C locale, so a letter is an ASCII
 * letter, as when the names were counted.
 */
export const NAMES_SCRIPT = `status=0
while [ $# -ge 2 ]; do
  path=$1; names=$2; shift 2
  LC_ALL=C grep -soE '[A-Za-z_][A-Za-z0-9_]*' -- "$path" | path="$path" names="$names" LC_ALL=C awk '
    BEGIN { n = split(ENVIRON["names"], list, " "); for (i = 1; i <= n; i++) want[list[i]] = 1 }
    { delete want[$0] }
    END { gone = 0; for (name in want) { print "missing name: " name " in " ENVIRON["path"]; gone = 1 } exit gone }' || status=1
done
exit $status`;
