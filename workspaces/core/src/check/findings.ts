import { fingerprint, hashBytes, type Digest } from "../snapshot/index.ts";
import { observations, type Diagnostic, type ProbeReceipt } from "../tools/index.ts";
import type { Decision, Proposal, ComparisonEvidence } from "./evidence.ts";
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
  if (!d.location) return { path: null, subject, code: d.code };
  const { path, line, endLine } = d.location;
  return { path, line, endLine, subject, code: d.code };
}
type Challenge = { proposal: Proposal; prior: Decision; answer: Decision };
export function corroboration({ proposal, prior, answer }: Challenge) {
  if (prior.part.claim !== proposal.claim || answer.part.claim !== proposal.claim) return;
  const original = prior.defects.find((d) => occurrence(d) === proposal.occurrence);
  if (!original) return;
  if (!proposal.locus?.code)
    return answer.defects.find((d) => occurrence(d) === proposal.occurrence);
  if (fingerprint(locus(original)) !== fingerprint(proposal.locus)) return;
  return answer.defects.find((candidate) => sameOccurrence({ original, candidate }));
}

type Pair = { original: Diagnostic; candidate: Diagnostic };

export function sameOccurrence({ original, candidate }: Pair) {
  if (occurrence(original) === occurrence(candidate)) return true;
  const { subject } = locus(original);
  if (!subject || subject !== locus(candidate).subject) return false;
  return matchesLocus({ original, candidate });
}

function matchesLocus({ original, candidate }: Pair) {
  const sameCode = normalizeCode(original.code) === normalizeCode(candidate.code);
  const sameAnchor = original.anchor.trim() === candidate.anchor.trim();
  const a = original.location;
  const b = candidate.location;
  if (!a || !b) return a === b && sameAnchor && sameCode;
  if (!nearby({ a, b })) return false;
  if (sameCode) return sameAnchor || overlaps({ a, b });
  return sameAnchor && sharedCause({ original, candidate });
}

type Span = NonNullable<Diagnostic["location"]>;
function nearby({ a, b }: { a: Span; b: Span }) {
  return a.path === b.path && a.line <= b.endLine + 2 && b.line <= a.endLine + 2;
}

function overlaps({ a, b }: { a: Span; b: Span }) {
  return (
    (a.line < b.endLine || (a.line === b.endLine && a.column < b.endColumn)) &&
    (b.line < a.endLine || (b.line === a.endLine && b.column < a.endColumn))
  );
}

function normalizeCode(code: string) {
  return code
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+/gu, "-");
}

function terms(text: string) {
  const words = text.toLowerCase().match(/\p{L}{4,}/gu);
  return new Set(
    words?.filter(
      (word) => !/^(?:this|that|with|from|when|then|will|does|into|have|only|without)$/u.test(word),
    ),
  );
}

function sharedCause({ original, candidate }: Pair) {
  const a = terms(original.observed + " " + original.code);
  const b = terms(candidate.observed + " " + candidate.code);
  const shared = a.intersection(b);
  if (!shared.size || shared.size * 2 < Math.min(a.size, b.size)) return false;
  const effects = terms(original.consequence).intersection(terms(candidate.consequence));
  return shared.union(effects).size >= 2;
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
type Basis = ComparisonEvidence["basis"];
const reasons = {
  absent: "No matching occurrence under the same policy on the base.",
  equivalent: "The same violation is covered by the baseline.",
  worsened: "The change exceeds prior coverage or weakens a guarantee.",
  inconclusive: "The available evidence cannot establish a comparable baseline.",
};
export function classification(input: {
  cell: Finding["cell"];
  basis: Basis;
  refs: readonly string[];
  audit: boolean;
  confirmed: boolean;
}): Pick<Finding, "comparison" | "status" | "blocking"> {
  const { cell, basis, refs, audit, confirmed } = input;
  const baseline = cell.startsWith("head/") ? "head/base" : "base/base";
  const status = basis === "equivalent" ? "existing" : basis === "inconclusive" ? "unknown" : "new";
  const blocking =
    cell.endsWith("/head") && (audit || status === "new" || (status === "unknown" && confirmed));
  return {
    status,
    blocking,
    comparison: {
      schema: "tenet.comparison/1",
      baseline,
      basis,
      reason: reasons[basis],
      refs: [...new Set(refs)],
    },
  };
}

type Observation = {
  c: Work;
  diagnostic: Diagnostic;
  refs: readonly string[];
  confirmedBy: string[];
  basis: Basis;
  confirmed: boolean;
};
export function latch({ tx, ...observation }: Observation & { tx: Tx }) {
  const { doc } = tx;
  const { c, diagnostic: d, refs, confirmedBy, basis, confirmed } = observation;
  const result = classification({
    cell: c.cell,
    basis,
    refs,
    audit: tx.plan.scope === "all",
    confirmed,
  });
  const id = stableId({ tx, d, c });
  const index = doc.findings.findIndex((f) => f.fingerprint === id);
  const old = doc.findings[index];
  const { anchor, ...detail } = d;
  void anchor;
  const f: Finding = {
    ...detail,
    id: old?.id ?? "F" + (doc.findings.length + 1),
    fingerprint: id,
    rows: doc.rows.filter((r) => r.claims.includes(c.id)).map((r) => r.id),
    claims: [c.id],
    clauses: [c.clause],
    cell: c.cell,
    evidence: refs,
    confirmedBy,
    ...result,
  };
  if (old) doc.findings[index] = merge(old, f);
  else {
    doc.findings.push(f);
    tx.ids.push(f.id);
  }
  if (!c.findings.includes(f.id)) c.findings.push(f.id);
  if (f.blocking) c.state = "fail";
}

function merge(a: Finding, b: Finding): Finding {
  const primary = b.blocking !== a.blocking ? b.blocking : b.status === "new" && a.status !== "new";
  const chosen = primary ? b : a;
  return {
    ...chosen,
    ...(b.code === "typescript@2#named-options" ? { code: b.code, expected: b.expected } : {}),
    rows: unique(a.rows, b.rows),
    claims: unique(a.claims, b.claims),
    clauses: unique(a.clauses, b.clauses),
    evidence: unique(a.evidence, b.evidence),
    confirmedBy: unique(a.confirmedBy, b.confirmedBy),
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
  if (c.cell.endsWith("/head")) {
    const confirmed = receipt.exit !== null || receipt.disposition === "interrupted";
    const proof = { tx, c, confirmed, refs: [id], confirmedBy: [object] };
    for (const { diagnostic, basis } of observations(receipt)) {
      if (!ids.has(diagnostic.subject)) continue;
      if (basis === "inconclusive" && !receipt.gaps.length)
        c.gaps.push(gap(c.id, "Missing comparison for " + diagnostic.code, "comparison"));
      latch({ ...proof, diagnostic, basis });
    }
  }
  recordGaps(c, receipt, object, ids);
  if (predicate && receipts(tx, c)) predicateCoverage(tx, c);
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
  tx.doc.settledProbes.push({ target, object, hit });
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

function stableId({ tx, d, c }: { tx: Tx; d: Diagnostic; c: Work }) {
  const { findings } = tx.doc;
  const semantic = tx.rules.get(c.id)?.binding.kind === "semantic";
  let ordinal = 0;
  let id = findingId(d, ordinal);
  for (;;) {
    const prior = findings.find((f) => f.fingerprint === id);
    if (
      !prior ||
      (!semantic &&
        !prior.claims.includes(c.id) &&
        prior.cell.endsWith("/head") === c.cell.endsWith("/head") &&
        fingerprint(prior.location) === fingerprint(d.location))
    )
      break;
    id = findingId(d, ++ordinal);
  }
  return id;
}
