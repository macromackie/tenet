import { posix } from 'node:path';
import { Option } from 'effect';
import { type Edit, isGoverned } from '../../protocol/index.mts';
import { EditError } from '../edit-error.mts';

/** Input of `findUngovernedAdd`: a case's or a fix's edits, with paths relative to the scope, and the contract's `governs`. */
type FindUngovernedAddInput = Readonly<{ edits: readonly Edit[]; governs: readonly string[] }>;

type IsUngovernedAddInput = Readonly<{ edit: Edit; governs: readonly string[] }>;

/** Whether the edit adds a file, by an empty find, that no `governs` glob matches after its exclusions. */
function isUngovernedAdd({ edit, governs }: IsUngovernedAddInput): boolean {
  const path = posix.normalize(edit.path);

  return edit.find.length === 0 && !isGoverned({ governs, path });
}

/**
 * The refusal of the first edit that adds a file the contract does not govern, or none. No case and no fix may add
 * such a file.
 */
export function findUngovernedAdd({ edits, governs }: FindUngovernedAddInput): Option.Option<EditError> {
  const index = edits.findIndex((edit) => isUngovernedAdd({ edit, governs }));
  const found = Option.fromUndefinedOr(edits[index]);
  const globs = JSON.stringify(governs);

  return Option.map(found, ({ path }) => {
    const message = `edit ${JSON.stringify(index + 1)} in ${JSON.stringify(path)}: no governs glob of the contract (${globs}) matches this path; add a file only at a path that a governs glob matches`;

    return new EditError({ index, message, path });
  });
}
