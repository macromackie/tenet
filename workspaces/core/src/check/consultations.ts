import { Schema as S } from "effect";
import { Change, Digest, Path, fingerprint } from "../snapshot/index.ts";
import { Side } from "../contracts/index.ts";
import { SearchSpec } from "./search.ts";
import type { Evidence } from "./evidence.ts";
import type { Tx } from "./coverage.ts";

const identity = {
  run: S.NonEmptyString,
  plan: Digest,
  conversation: S.Natural,
  task: S.Natural,
  call: S.NonEmptyString,
  owner: S.Natural,
  assignment: S.NullOr(S.NonEmptyString),
};
export const Consultation = S.Struct({
  ...identity,
  id: Digest,
  nestedTask: S.NullOr(S.Natural),
  innerCall: S.NullOr(S.NonEmptyString),
  claims: S.Array(S.Struct({ claim: Digest, attempt: S.Natural })),
  kind: S.Literals([
    "file",
    "policy",
    "graph",
    "diff",
    "search",
    "subjects",
    "probe",
    "delegate",
    "history",
  ]),
  side: Side,
  cursor: S.optionalKey(S.Natural),
  request: Digest,
  source: Digest,
  domain: Digest,
  artifact: Digest,
  outcome: S.Literals(["complete", "empty", "gap"]),
  path: S.optionalKey(Path),
  diff: S.optionalKey(
    S.Struct({ from: S.Literals(["base", "previous"]), change: Change, hunks: Digest }),
  ),
  search: S.optionalKey(SearchSpec),
  receipt: S.optionalKey(Digest),
  receipts: S.optionalKey(S.Array(Digest)),
  history: S.optionalKey(S.Struct({ run: S.NonEmptyString, manifest: Digest })),
});
export type Consultation = typeof Consultation.Type;
export function consultationId(value: Omit<Consultation, "id">) {
  return fingerprint(["consultation/1", value]);
}
export const Delivery = S.Struct({
  ...identity,
  consultations: S.Array(Digest),
  request: Digest,
  text: Digest,
  refs: S.Array(S.NonEmptyString),
  producer: S.NonEmptyString,
  handle: S.NullOr(S.NonEmptyString),
  cursor: S.NullOr(S.NonEmptyString),
});
export type Delivery = typeof Delivery.Type;

function authorized(tx: Tx, value: Consultation | Delivery) {
  const { doc, op } = tx;
  if (
    value.run !== doc.run ||
    value.plan !== doc.plan ||
    value.conversation !== op.conversation ||
    value.owner !== op.task
  )
    return false;
  if (op.actor === "root") return !value.assignment && value.task === op.task;
  return doc.batches.some(
    (b) =>
      b.id === value.assignment &&
      b.role === op.actor &&
      b.task === value.owner &&
      b.conversation === value.conversation &&
      (b.status === "assigned" || b.status === "reported") &&
      op.atMs < b.deadlineMs,
  );
}
export function recordConsultation(tx: Tx, value: Consultation) {
  const { id, ...body } = value;
  if (!authorized(tx, value) || consultationId(body) !== id) return "Invalid consultation";
  if (!validParent(value, tx)) return "Invalid nested call";
  const issue = assignment(tx, value);
  if (issue) return issue;
  tx.doc.consultations = [...(tx.doc.consultations ?? []), value];
  return;
}
function validParent(item: Consultation, tx: Tx) {
  if (item.nestedTask === null) return item.innerCall === null;
  return (
    tx.op.actor === "worker" &&
    tx.doc.batches.some((b) => b.id === item.assignment && b.proposal === null) &&
    item.nestedTask !== item.task &&
    item.innerCall?.startsWith(item.call + "/") &&
    ["file", "search", "graph"].includes(item.kind)
  );
}
function assignment(tx: Tx, value: Consultation) {
  const batch = tx.doc.batches.find((b) => b.id === value.assignment);
  for (const { claim, attempt } of value.claims) {
    if (tx.claims.get(claim)?.attempt !== attempt) return "Stale consultation";
    if (batch && !batch.parts.some((p) => p.claim === claim && p.attempt === attempt))
      return "Outside assignment";
  }
  return;
}
function belongs(item: Consultation, value: Delivery) {
  return (
    item.conversation === value.conversation &&
    item.assignment === value.assignment &&
    (!item.nestedTask || (item.task === value.task && item.call === value.call))
  );
}
function references(tx: Tx, e: Evidence) {
  const item = tx.doc.consultations?.find((q) => q.id === e.consultation);
  if (!item || item.kind !== e.kind || item.side !== e.side) return false;
  if (!item.claims.some((p) => p.claim === e.claim && p.attempt === e.attempt)) return false;
  return sameSource(item, e);
}
function sameSource(item: Consultation, e: Evidence) {
  if (e.kind === "search") return item.outcome === "complete" && sameSearch(item, e);
  if (item.path && item.path !== e.location?.path) return false;
  return e.source === item.source && (item.receipt ?? null) === e.receipt;
}
function sameSearch(item: Consultation, e: Evidence) {
  return !!item.search && fingerprint(item.search) === fingerprint(e.search?.spec ?? null);
}
function delivered(e: Evidence, d: Delivery) {
  return (
    e.consultation &&
    d.consultations.includes(e.consultation) &&
    d.refs.includes(e.receipt ?? e.id) &&
    e.call === d.call &&
    e.task === d.owner
  );
}
export function recordDelivery(tx: Tx, value: Delivery, refs: readonly Evidence[]) {
  if (!refs.every((e) => delivered(e, value) && references(tx, e)))
    return "Evidence absent from delivery";
  if (!authorized(tx, value) || !value.consultations.length) return "Invalid delivery";
  for (const id of value.consultations) {
    const item = tx.doc.consultations?.find((v) => v.id === id);
    if (!item || !belongs(item, value)) return "Unbound delivery";
    if (item.claims.some((c) => tx.claims.get(c.claim)?.attempt !== c.attempt))
      return "Stale delivery";
  }
  attributeReceipts(tx, value);
  tx.doc.deliveries = [...(tx.doc.deliveries ?? []), value];
  return;
}
function hostReceipt(e: Evidence, q: Consultation) {
  if (e.kind !== "probe" || e.origin || e.call || !e.receipt) return;
  if (q.receipt === e.receipt || q.receipts?.includes(e.receipt)) return e.receipt;
  return;
}
// Host diagnostics can settle before the agent receives the result. Bind only the
// first committed delivery of that receipt, without granting new claim coverage.
function attributeReceipts(tx: Tx, delivery: Delivery) {
  const q = tx.doc.consultations?.find(
    (item) => item.kind === "probe" && delivery.consultations.includes(item.id),
  );
  if (!q || !delivery.refs.length) return;
  const ids = new Set(tx.doc.findings.flatMap((f) => f.evidence));
  const { conversation, owner: task, call } = delivery;
  for (const [index, e] of tx.doc.evidence.entries()) {
    const receipt = hostReceipt(e, q);
    if (!receipt || !ids.has(e.id) || !delivery.refs.includes(receipt)) continue;
    tx.doc.evidence[index] = { ...e, conversation, task, call, consultation: q.id };
  }
}
export function quoted(tx: Tx, ref: Evidence) {
  const source = tx.doc.evidence.find((e) => e.id === ref.parent);
  if (
    !source ||
    source.origin ||
    source.conversation !== ref.conversation ||
    source.call !== ref.call ||
    source.consultation !== ref.consultation ||
    !subspan(source, ref)
  )
    return false;
  return tx.doc.deliveries?.some(
    (d) =>
      d.call === source.call &&
      d.conversation === ref.conversation &&
      d.refs.includes(source.id) &&
      d.consultations.includes(source.consultation ?? source.source),
  );
}

function subspan(source: Evidence, ref: Evidence) {
  const a = source.location,
    b = ref.location;
  if (!a || !b || a.path !== b.path || source.source !== ref.source || source.side !== ref.side)
    return false;
  if ((source.kind === "search" ? "file" : source.kind) !== ref.kind) return false;
  return inside(a, b) && (ref.truncated || whole(source));
}
function whole(e: Evidence) {
  return !e.truncated && !e.range?.start;
}
function inside(a: NonNullable<Evidence["location"]>, b: NonNullable<Evidence["location"]>) {
  return (
    (b.line > a.line || (b.line === a.line && b.column >= a.column)) &&
    (b.endLine < a.endLine || (b.endLine === a.endLine && b.endColumn <= a.endColumn))
  );
}
