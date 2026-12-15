import { Effect } from "effect";
import type * as C from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import { assess, validateAssessments } from "./assessment.ts";
import { reconcile } from "./coverage.ts";
import { decodeEvidence, encode } from "./decode.ts";
import { type EvidenceError, integrity, invalid } from "./errors.ts";
import { Inventory } from "./manifest.ts";
import { AuthorityEvidence, type ObligationAssessment, type StoredProof } from "./proof.ts";
import { authority, loss, transitions, type Transition } from "./transitions.ts";

function details(change: C.PolicyChange) {
  const owners = new Set([change.baseOwner, ...change.affectedOwners]);
  const describe = (values: readonly string[]) => values.join(", ") || "none";
  return [
    `Affected owners — ${describe([...owners])}.`,
    `Lost subjects — ${describe(change.lostSubjects)}.`,
    `Missing projections — ${describe(change.missingProjections)}.`,
    `Obsolete checks — ${describe(change.obsoleteChecks)}.`,
    `Decision — ${change.decision?.id ?? "unresolved"}.`,
  ].join(" ");
}

type Citation = { key: K.Digest; proof: StoredProof };

function violation(item: C.Obligation, change: C.PolicyChange, cited: Citation[]): C.Defect {
  const defects = cited.flatMap(({ proof }) => proof.trace.value.failures);
  const hidden = defects.map((d) => `${d.path}:${d.line} — ${d.message} (${d.observed})`);
  const name = change.clause.includes("#") ? change.clause : "Pack " + change.clause;
  const summary = `${name} was ${change.kind} without complete authorization or migration.`;
  const message = hidden.length
    ? `${summary} Concealed base/head defects — ${hidden.join(", ")}.`
    : summary;
  return {
    path: item.target,
    line: 1,
    column: 1,
    anchor: change.clause,
    code: authority,
    severity: "error",
    message,
    observed: message + " " + details(change),
    expected:
      "Preserve coverage or record a decision from the base owner and migrate all projections.",
    consequence: "Head code can escape a previously required check.",
    guidance: "Restore the guarantee or complete the owner decision and downstream migration.",
  };
}

type Sources = { cited: Citation[]; missing: string[] };

function absentClaims({ change, prior }: Transition) {
  const subjects = new Set(prior.map((item) => item.subject));
  const missing = change.lostSubjects.filter(
    (path) => !/[*?{[]/u.test(path) && !subjects.has(path),
  );
  if (!prior.length && loss(change) && change.clause.includes("#")) missing.push(change.clause);
  return missing;
}

const citations = Effect.fnUntraced(function* (
  transition: Transition,
  lookup: (item: C.Obligation) => Effect.Effect<Citation | undefined, EvidenceError>,
) {
  const cited: Citation[] = [];
  const missing = absentClaims(transition);
  const { change, prior } = transition;
  for (const item of prior) {
    const source = yield* lookup(item);
    if (item.clause === change.clause)
      yield* integrity(item.requirement === change.baseRequirement, "Wrong prior requirement");
    if (source) cited.push(source);
    if (!source || source.proof.trace.value.gap) missing.push(item.subject);
  }
  return { cited, missing };
});

function gap({ missing }: Sources) {
  return missing.length ? "Incomplete base/head proofs for " + missing.join(", ") : null;
}

const conclusion = Effect.fnUntraced(function* (
  { item, change }: Transition,
  sources: Sources,
  original: C.Observation,
) {
  if (item.binding.kind !== "embedded") return yield* invalid("Expected embedded authority rule");
  const { id, requirement } = item;
  const { cited } = sources;
  const comparisons = cited.map(({ key, proof }) => ({ id: proof.obligation.id, evidence: key }));
  const support = yield* encode(AuthorityEvidence, { subject: item.subject, change, comparisons });
  // Enrich the policy-loss finding once, keeping independent defects through reconciliation.
  const independent = original.failures.filter(
    (failure) => failure.code !== authority || failure.anchor !== change.clause,
  );
  const failures = [violation(item, change, cited), ...independent];
  const value = { id, support, failures, gap: gap(sources) ?? original.gap };
  const key = { name: "evidence.authority", version: 2, input: { id, requirement, comparisons } };
  const root = { key, hash: K.fingerprint(value) };
  const deps = cited.map(({ proof }) => proof.trace.root);
  const trace = { value, root, deps, reused: false };
  return { obligation: item, verifier: "embedded:" + item.binding.rule, trace };
});

const checkSource = Effect.fnUntraced(function* (
  inv: C.Inventory,
  item: C.Obligation,
  result: ObligationAssessment | undefined,
) {
  const proofs = new Map<K.Digest, StoredProof>();
  yield* assess(inv, item, result, proofs, new Map());
  for (const [key, proof] of proofs) return { key, proof };
  return undefined;
});

export const reconcileAuthority = Effect.fn("tenet.evidence.reconcileAuthority")(function* (
  inv: C.Inventory,
  assessments: readonly ObligationAssessment[],
) {
  yield* decodeEvidence(Inventory, inv);
  const results = yield* authorityResults(inv, assessments, transitions(inv));
  return [...results.values()];
});

export const authorityResults = Effect.fnUntraced(function* (
  inv: C.Inventory,
  assessments: readonly ObligationAssessment[],
  plan: Transition[],
  hasExcluded = false,
) {
  const checked = yield* validateAssessments(inv, assessments);
  const results = yield* reconcile(inv, checked, hasExcluded);
  const lookup = (item: C.Obligation) => checkSource(inv, item, results.get(item.id));
  for (const transition of plan) {
    const { item, approved } = transition;
    const original = yield* lookup(item);
    if (!original) {
      if (!results.has(item.id))
        results.set(item.id, {
          id: item.id,
          outcome: "unverified",
          reason: "Missing policy authority assessment",
        });
      continue;
    }
    const sources = yield* citations(transition, lookup);
    const { id } = item;
    if (approved) {
      const reason = gap(sources);
      if (reason && !original.proof.trace.value.failures.length)
        results.set(id, { id, outcome: "unverified", reason });
    } else {
      results.set(id, {
        id,
        outcome: "violated",
        proof: yield* conclusion(transition, sources, original.proof.trace.value),
      });
    }
  }
  return results;
});

export const verifyAuthority = Effect.fnUntraced(function* (
  inv: C.Inventory,
  proofs: ReadonlyMap<K.Digest, StoredProof>,
) {
  if (!inv.policyChanges?.length) return;
  const sources = new Map<K.Digest, Citation>();
  for (const [key, proof] of proofs) sources.set(proof.obligation.id, { key, proof });
  for (const transition of transitions(inv)) {
    const { item, approved } = transition;
    const trace = sources.get(item.id)?.proof.trace;
    if (!trace) continue;
    const claims = yield* citations(transition, (candidate) =>
      Effect.succeed(sources.get(candidate.id)),
    );
    if (approved) {
      yield* integrity(
        trace.value.failures.length > 0 || gap(claims) === null,
        "Missing authority evidence",
      );
      continue;
    }
    yield* decodeEvidence(AuthorityEvidence, trace.value.support);
    const expected = (yield* conclusion(transition, claims, trace.value)).trace;
    const stored = { ...expected, deps: K.fingerprint(expected.deps) };
    yield* integrity(K.fingerprint(trace) === K.fingerprint(stored), "Authority evidence mismatch");
  }
});
