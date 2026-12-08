/** One candidate per clause, so the second reader judges each clause once. */
import { Option } from 'effect';
import type { FoundCandidate } from './types.mts';

/** Input of `mergeCandidates`. */
type MergeCandidatesInput = { readonly candidates: readonly FoundCandidate[] };

/** Input of `addUnseen`. */
type AddUnseenInput<Item> = { readonly items: readonly Item[]; readonly more: readonly Item[] };

/** The items, then each of `more` that is not equal to one already there. */
function addUnseen<Item>({ items, more }: AddUnseenInput<Item>): readonly Item[] {
  const written = items.map((item) => JSON.stringify(item));
  const seenItems = new Set(written);

  function isUnseen(item: Item): boolean {
    const text = JSON.stringify(item);

    return !seenItems.has(text);
  }

  const unseen = more.filter((item) => isUnseen(item));

  return [...items, ...unseen];
}

/** Input of `joinCandidate`. */
type JoinCandidateInput = { readonly first: FoundCandidate; readonly next: FoundCandidate };

/** The first candidate of a clause, with the failures and findings of a later one it lacks added, and its input when it had none. */
function joinCandidate({ first, next }: JoinCandidateInput): FoundCandidate {
  const failures = addUnseen({ items: first.failures, more: next.failures });
  const findings = addUnseen({ items: first.findings, more: next.findings });
  const input = Option.orElse(first.input, () => next.input);

  return { ...first, failures, findings, input };
}

/**
 * The candidates, one per clause, in the order each clause first appears. A clause that more than one source names
 * keeps the source of the first, and carries the evidence of each.
 */
export function mergeCandidates({ candidates }: MergeCandidatesInput): readonly FoundCandidate[] {
  const mergedCandidates = new Map<string, FoundCandidate>();

  for (const next of candidates) {
    const first = mergedCandidates.get(next.clause.id);

    if (first === undefined) {
      mergedCandidates.set(next.clause.id, next);
    } else {
      const joined = joinCandidate({ first, next });

      mergedCandidates.set(next.clause.id, joined);
    }
  }

  return [...mergedCandidates.values()];
}
