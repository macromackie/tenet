import type { Digest } from "../../snapshot/index.ts";
import type { ChecklistDoc, Claim } from "../checklist/checklist-document.ts";
import type { Consultation } from "../evidence/consultation-records.ts";

// A record can match several selectors. Its original ordinal fixes both multiplicity and seal order.
function index<K, T>(items: readonly T[], keys: (item: T) => readonly K[]) {
  const groups = new Map<K, { ordinal: number; item: T }[]>();
  for (const [ordinal, item] of items.entries()) {
    const row = { ordinal, item };
    for (const key of keys(item)) groups.getOrInsertComputed(key, () => []).push(row);
  }
  return (selected: Iterable<K>) => {
    const positions = new Set<{ ordinal: number; item: T }>();
    for (const key of selected)
      for (const position of groups.get(key) ?? []) positions.add(position);
    return [...positions].sort((a, b) => a.ordinal - b.ordinal).map(({ item }) => item);
  };
}

function parentKey(q: Consultation) {
  return JSON.stringify([q.conversation, q.task, q.call]);
}

function queryKeys(q: Consultation): (string | number)[] {
  const keys: (string | number)[] = [q.id];
  if (q.nestedTask !== null) keys.push(parentKey(q));
  if (q.kind === "delegate") return keys;
  if (q.claims.length) for (const p of q.claims) keys.push("claim/" + p.claim);
  else if (q.conversation !== 1 || q.kind !== "probe") keys.push(q.conversation);
  return keys;
}

export function observationIndex(doc: ChecklistDoc) {
  const assigned = new Map<Digest, Set<number>>();
  for (const b of doc.batches)
    for (const part of b.parts)
      assigned.getOrInsertComputed(part.claim, () => new Set()).add(b.conversation);
  const decided = new Set(doc.decisions.map((d) => d.part.claim));
  const workers = index(doc.batches, (b) => [b.conversation]);
  const evidence = index<Digest | number, ChecklistDoc["evidence"][number]>(doc.evidence, (e) =>
    !e.consultation && !e.origin && e.conversation && e.kind !== "probe"
      ? [e.claim, e.conversation]
      : [e.claim],
  );
  const queries = index(doc.consultations ?? [], queryKeys);
  const deliveries = index(doc.deliveries ?? [], (d) => d.consultations);
  return ({ id }: Claim) => {
    const conversations = new Set(assigned.get(id));
    const selected = new Set<string | number>(["claim/" + id]);
    for (const e of evidence([id])) {
      if (e.origin) continue;
      if (e.conversation) conversations.add(e.conversation);
      if (e.consultation) selected.add(e.consultation);
    }
    if (decided.has(id)) conversations.add(1);
    for (const conversation of conversations) selected.add(conversation);
    // A script can select one excerpt using another nested query's result.
    const direct = queries(selected);
    const parents = direct.filter((q) => q.nestedTask !== null).map(parentKey);
    const consultations = parents.length ? queries([...selected, ...parents]) : direct;
    return {
      workers: workers(conversations).map(({ conversation, effort }) => ({ conversation, effort })),
      evidence: evidence([id, ...conversations]),
      consultations,
      deliveries: deliveries(consultations.map((q) => q.id)),
    };
  };
}
