import type { Contract, Edit } from '../../protocol/index.mts';

/** Input of `filterScopedEdits`. Edit paths are relative to the project root. */
type FilterScopedEditsInput = { readonly contract: Contract; readonly edits: readonly Edit[] };

/**
 * The edits as a case of this contract takes them: only those inside its scope, with paths relative to the scope.
 * A contract governs only files in its scope, so the edits it leaves out touch no file it governs.
 */
export function filterScopedEdits({ contract, edits }: FilterScopedEditsInput): readonly Edit[] {
  if (contract.scope.length === 0) {
    return edits;
  }

  const prefix = `${contract.scope}/`;
  const inside = edits.filter((edit) => edit.path.startsWith(prefix));

  return inside.map((edit) => ({ ...edit, path: edit.path.slice(prefix.length) }));
}
