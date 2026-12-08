import { Buffer } from 'node:buffer';
import { posix } from 'node:path';
import type { Contract, Edit } from '../../protocol/index.mts';

/** Input of `listGovernedFiles`: the contract whose governed files a check is told, and the edits of the run's case. */
type ListGovernedFilesInput = Readonly<{ contract: Contract; edits: readonly Edit[] }>;

/**
 * The governed files of a contract as a check is told them: relative to the scope, with `/` separators, sorted by
 * byte order, each once. `governed` is relative to the project root, and every governed file lies under the scope.
 * A file that an edit of the case adds, by an empty find, is governed on that case, and its path is already relative
 * to the scope.
 */
export function listGovernedFiles({ contract, edits }: ListGovernedFilesInput): readonly string[] {
  const relative = contract.governed.map((file) => posix.relative(contract.scope, file));
  const adding = edits.filter((edit) => edit.find.length === 0);
  const added = adding.map((edit) => posix.normalize(edit.path));
  const listedPaths = new Set([...relative, ...added]);
  const encoded = [...listedPaths].map((path) => Buffer.from(path));
  // oxlint-disable-next-line max-params -- Array sorting hands the comparator two values.
  const sorted = encoded.toSorted((left, right) => Buffer.compare(left, right));

  return sorted.map((bytes) => bytes.toString('utf-8'));
}
