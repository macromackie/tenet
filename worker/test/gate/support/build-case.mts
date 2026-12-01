/** Builds an exam case for gate tests. */

import type { Case, Edit } from '../../../protocol/index.mts';

/** Input of `buildCase`. Without `edits`, the case is the code as it is. */
export type BuildCaseInput = { readonly edits?: readonly Edit[]; readonly kind: Case['kind']; readonly name: string };

/** A `bug` case expects `violated`, and every other kind expects `holds`. */
export function buildCase({ edits = [], kind, name }: BuildCaseInput): Case {
  if (kind === 'bug') {
    return { edits, expected: 'violated', kind, name, why: `planted ${name}` };
  }

  return { edits, expected: 'holds', kind, name, why: `correct ${name}` };
}
