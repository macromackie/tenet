/** Builds one clause for lead tests. */

import { deriveClauseId, type Clause, type Source } from 'tenet/protocol';

/** Input of `buildClause`. */
type BuildClauseInput = { readonly sentence: string; readonly source: Source };

/** A clause whose id is the slug of its sentence. */
export function buildClause({ sentence, source }: BuildClauseInput): Clause {
  const id = deriveClauseId({ sentence });

  return { id, line: 9, prose: '', sentence, source };
}
