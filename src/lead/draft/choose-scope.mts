/** Chooses the scope of a new contract: the deepest scope of an existing contract that holds the piece. */

import type { Contract } from '../../protocol/index.mts';

/** Input of `chooseScope`. `path` is the piece's path, relative to the project root. */
type ChooseScopeInput = { readonly contracts: readonly Contract[]; readonly path: string };

/** A new contract joins the `.contracts/` folder nearest to its piece, or the root one when there is none. */
export function chooseScope({ contracts, path }: ChooseScopeInput): string {
  const scopes = contracts.map((contract) => contract.scope);
  const holding = scopes.filter((scope) => scope !== '' && (path === scope || path.startsWith(`${scope}/`)));
  const deepest = holding.toSorted().at(-1);

  return deepest ?? '';
}
