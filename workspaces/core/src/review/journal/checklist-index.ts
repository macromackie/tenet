import { HashMap, Option } from "effect";
import type { ChecklistDoc, Consultation, Delivery } from "../../check/index.ts";
import type { Digest } from "../../snapshot/index.ts";

type Positions = HashMap.HashMap<string, number>;
type Index = {
  claims: ReadonlyMap<string, number>;
  evidence: Positions;
  observations: Positions;
  consultations: Positions;
  deliveries: Positions;
};
const indexes = new WeakMap<ChecklistDoc, Index>();
function extend<T>(items: readonly T[], keys: (item: T) => string[], prior?: Positions, start = 0) {
  let index = prior ?? HashMap.empty<string, number>();
  for (let i = start; i < items.length; i++) {
    const item = items[i];
    if (!item) continue;
    for (const key of keys(item)) if (!HashMap.has(index, key)) index = HashMap.set(index, key, i);
  }
  return index;
}
function deliveryKeys(d: Delivery) {
  const keys = d.refs.flatMap((ref) =>
    d.consultations.map((q) => JSON.stringify([d.conversation, d.call, q, ref])),
  );
  if (d.handle) {
    keys.push(d.handle);
    if (d.cursor) keys.push(d.handle + "/" + d.cursor);
  }
  return keys;
}
function consultationKeys(q: Consultation) {
  if (!q.nestedTask) return ["T" + q.id.slice(3)];
  return [JSON.stringify([q.task, q.call, q.nestedTask, q.innerCall])];
}
function countObservations(doc: ChecklistDoc, evidence: Positions, prior?: Positions, start = 0) {
  let counts = prior ?? HashMap.empty<string, number>();
  for (let i = start; i < doc.operations.length; i++) {
    const reply = doc.operations[i]?.reply;
    if (!reply?.ok) continue;
    const claims = new Set<string>();
    for (const id of reply.ids) {
      const item = doc.evidence[position(evidence, id)];
      if (item) claims.add(item.claim);
    }
    for (const claim of claims) {
      const n = Option.getOrElse(HashMap.get(counts, claim), () => 0);
      counts = HashMap.set(counts, claim, n + 1);
    }
  }
  return counts;
}
export function observationCount(doc: ChecklistDoc, claim: Digest) {
  return Option.getOrElse(HashMap.get(index(doc).observations, claim), () => 0);
}
function build(doc: ChecklistDoc): Index {
  const evidence = extend(doc.evidence, (e) => [e.id]);
  return {
    claims: new Map(doc.claims.map((claim, i) => [claim.id, i])),
    evidence,
    observations: countObservations(doc, evidence),
    consultations: extend(doc.consultations ?? [], consultationKeys),
    deliveries: extend(doc.deliveries ?? [], deliveryKeys),
  };
}
function index(doc: ChecklistDoc) {
  return indexes.getOrInsertComputed(doc, build);
}
// Store positions so receipt attribution reads the record from the requested snapshot.
// Persistent maps keep a rejected transaction or a retry on an older branch isolated.
export function extendIndex(previous: ChecklistDoc, doc: ChecklistDoc) {
  const prior = index(previous);
  const evidence = extend(doc.evidence, (e) => [e.id], prior.evidence, previous.evidence.length);
  indexes.set(doc, {
    claims: prior.claims,
    evidence,
    observations: countObservations(doc, evidence, prior.observations, previous.operations.length),
    consultations: extend(
      doc.consultations ?? [],
      consultationKeys,
      prior.consultations,
      previous.consultations?.length,
    ),
    deliveries: extend(
      doc.deliveries ?? [],
      deliveryKeys,
      prior.deliveries,
      previous.deliveries?.length,
    ),
  });
}
function position(map: Positions, key: string) {
  return Option.getOrElse(HashMap.get(map, key), () => -1);
}
export function claimById(doc: ChecklistDoc, id?: Digest) {
  if (!id) return;
  return doc.claims[index(doc).claims.get(id) ?? -1];
}
export function evidenceById(doc: ChecklistDoc, id: string) {
  return doc.evidence[position(index(doc).evidence, id)];
}
export function consultationByKey(doc: ChecklistDoc, key: string) {
  return doc.consultations?.[position(index(doc).consultations, key)];
}
export function deliveryByKey(doc: ChecklistDoc, key: string) {
  return doc.deliveries?.[position(index(doc).deliveries, key)];
}
