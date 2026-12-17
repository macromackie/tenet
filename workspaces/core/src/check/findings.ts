import { fingerprint, hashBytes, type Digest } from "../snapshot/index.ts";
import type { Diagnostic, ProbeReceipt } from "../tools/index.ts";
import type { Proposal } from "./evidence.ts";
import type { Finding } from "./types.ts";
import type { Tx, Work } from "./coverage.ts";
import { exact, receipts } from "./coverage.ts";
import { siteCode } from "./macro-gap-sites.ts";
import { gap } from "./plan.ts";
import { bytes } from "./identity.ts";
export function occurrence(d: Diagnostic) {
  return fingerprint([d.location, d.subject, d.code, d.anchor.trim().replace(/\s+/gu, " ")]);
}
export function locus(d: Diagnostic): NonNullable<Proposal["locus"]> {
  const subject = d.subject.trim().replace(/\s+/gu, " ").toLowerCase();
  if (!d.location) return { path: null, subject };
  const { path, line, endLine } = d.location;
  return { path, line, endLine, subject };
}
export function matchesProposal(v: Proposal, claim: Digest, d: Diagnostic) {
  if (v.claim !== claim) return false;
  if (occurrence(d) === v.occurrence) return true;
  const prior = v.locus;
  if (!prior) return false;
  if (prior.path === null)
    return !d.location && prior.subject !== "" && prior.subject === locus(d).subject;
  const next = d.location;
  return (
    next?.path === prior.path && next.line <= prior.endLine + 2 && prior.line <= next.endLine + 2
  );
}
function findingId(d: Diagnostic, ordinal: number) {
  return fingerprint([
    "finding/2",
    d.location?.path ?? null,
    d.subject,
    d.code === "typescript@2#named-options" ? "typescript@2#named-arguments" : d.code,
    d.anchor.trim().replace(/\s+/gu, " "),
    ordinal,
  ]);
}
function unique<T>(a: readonly T[], b: readonly T[]) {
  return [...new Set([...a, ...b])].sort();
}
export function latch(
  tx: Tx,
  c: Work,
  d: Diagnostic,
  refs: readonly string[],
  confirmedBy: string[],
) {
  const { doc } = tx;
  const blocking = tx.rules.get(c.id)?.blocking ?? false;
  const id = stableId(doc.findings, d);
  const index = doc.findings.findIndex((f) => f.fingerprint === id);
  const old = doc.findings[index];
  const { anchor, ...detail } = d;
  void anchor;
  const rows = doc.rows.filter((r) => r.claims.includes(c.id)).map((r) => r.id);
  const f: Finding = {
    ...detail,
    id: "F" + (doc.findings.length + 1),
    fingerprint: id,
    rows,
    claims: [c.id],
    clauses: [c.clause],
    cell: c.cell,
    evidence: refs,
    confirmedBy,
    status: "unknown",
    blocking,
  };
  if (index < 0) {
    doc.findings.push(f);
    tx.ids.push(f.id);
  } else doc.findings[index] = old ? merge(old, f) : f;
  const handle = old?.id ?? f.id;
  if (!c.findings.includes(handle)) c.findings.push(handle);
  if (blocking) c.state = "fail";
}
function merge(a: Finding, b: Finding): Finding {
  return {
    ...a,
    ...(b.code === "typescript@2#named-options" ? { code: b.code, expected: b.expected } : {}),
    rows: unique(a.rows, b.rows),
    claims: unique(a.claims, b.claims),
    clauses: unique(a.clauses, b.clauses),
    cell: b.blocking ? b.cell : a.cell,
    evidence: unique(a.evidence, b.evidence),
    confirmedBy: unique(a.confirmedBy, b.confirmedBy),
    status: a.blocking !== b.blocking ? "existing" : a.status,
    blocking: a.blocking || b.blocking,
  };
}
function link(
  tx: Tx,
  c: Work,
  receipt: ProbeReceipt,
  object: Digest,
  ids: Set<string>,
  predicate: boolean,
) {
  const id = "E" + (tx.doc.evidence.length + 1);
  tx.doc.evidence.push({
    id,
    kind: "probe",
    claim: c.id,
    cell: c.cell,
    side: c.cell.endsWith("/head") ? "head" : "base",
    source: receipt.inputs,
    location: null,
    excerpt: object,
    conversation: null,
    task: null,
    call: null,
    receipt: object,
    truncated: false,
    origin: null,
  });
  c.evidence.push(id);
  c.receipts.push(object);
  c.receipts.sort();
  for (const d of receipt.diagnostics) if (ids.has(d.subject)) latch(tx, c, d, [id], [object]);
  recordGaps(c, receipt, object, ids);
  if (predicate && receipts(tx, c)) {
    predicateCoverage(tx, c);
  }
}
function recordGaps(c: Work, receipt: ProbeReceipt, object: Digest, ids: Set<string>) {
  const probe = { adapter: receipt.adapter, receipt: object };
  const sites = new Map(receipt.macroSites?.map((s) => [s.reason, s.id]));
  for (const reason of receipt.gaps) {
    const site = sites.get(reason);
    c.gaps.push({ ...gap(c.id, reason, site ? siteCode(site) : "probe"), probe });
  }
  if (receipt.gaps.length) return;
  const covered = new Set(receipt.covered);
  if ([...ids].some((id) => !covered.has(id)))
    c.gaps.push({ ...gap(c.id, "Missing probe coverage", "probe"), probe });
}
function predicateCoverage(tx: Tx, c: Work) {
  const universe = tx.plan.sets.find((s) => s.id === c.subjects)?.members.map((m) => m.id) ?? [];
  const bound = tx.menu.consumers
    .filter((u) => u.claim === c.id && u.use === "predicate")
    .flatMap((u) => u.subjects);
  if (!exact(bound, universe)) c.gaps.push(gap(c.id, "Incomplete predicate bindings"));
  if (!c.gaps.length) c.covered = [c.subjects];
  else if (c.state !== "fail") c.state = "inconclusive";
}
export function probe(tx: Tx, target: Digest, object: Digest, r: ProbeReceipt, hit: boolean) {
  const t = tx.menu.targets.find((t) => t.id === target);
  if (!t || t.key !== r.key || !exact(r.targets, t.targets) || hashBytes(bytes(r)) !== object)
    return "Invalid receipt";
  if (tx.doc.settledProbes.some((p) => p.target === target)) return "Duplicate probe";
  const current = tx.menu.consumers.some(
    (u) =>
      u.target === target && u.use === "predicate" && tx.rules.get(u.claim)?.cell === "head/head",
  );
  const inherited = current ? r.inheritedDiagnostics?.length : 0;
  tx.doc.settledProbes.push({ target, object, hit, ...(inherited ? { inherited } : {}) });
  return applyReceipt(tx, target, r, object);
}
function applyReceipt(tx: Tx, target: Digest, r: ProbeReceipt, object: Digest) {
  const consumers = new Map<Digest, Set<string>>();
  for (const u of tx.menu.consumers.filter((x) => x.target === target && x.use !== "context")) {
    const set = consumers.getOrInsertComputed(u.claim, () => new Set());
    for (const id of u.subjects) set.add(id);
  }
  for (const [key, ids] of consumers) {
    const c = tx.claims.get(key);
    if (!c || c.state === "pending") return "Probe before begin";
    if (c.state === "unaffected") continue;
    if (c.origin) {
      if (!c.receipts.includes(object)) return "Conflicting carried receipt";
      continue;
    }
    link(tx, c, r, object, ids, tx.rules.get(key)?.binding.kind !== "semantic");
  }
  return;
}

function stableId(findings: readonly Finding[], d: Diagnostic) {
  let ordinal = 0;
  let id = findingId(d, ordinal);
  for (;;) {
    const prior = findings.find((f) => f.fingerprint === id);
    if (!prior || fingerprint(prior.location) === fingerprint(d.location)) break;
    id = findingId(d, ++ordinal);
  }
  return id;
}
