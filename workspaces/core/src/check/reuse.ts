import { Observations, observations, historyInputs } from "./seen.ts";
import { Clock, Effect } from "effect";
import { fingerprint, hashBytes, type Digest } from "../snapshot/index.ts";
import type { PlanClaim } from "../contracts/index.ts";
import { DependencyManifest, Roots, dependencies, claimRoot, type Inputs } from "./dependencies.ts";
import { parse, problem, type CheckError } from "./errors.ts";
import type { Archive, PriorClaim } from "./history.ts";
import { Evidence, type Origin, type Why } from "./evidence.ts";
import { ChecklistDoc, type Claim } from "./types.ts";
import { delta, reason } from "./invalidation.ts";
import { inventory, covered, exact, supportedPass } from "./coverage.ts";
import { host, type Op } from "./commands.ts";
import { bytes } from "./identity.ts";
import { verifyReceipt } from "./ports.ts";
export type ProofCache = Map<Digest, { doc: ChecklistDoc; roots: Roots }>;
type CurrentInputs = Inputs & { proofs?: ProofCache; claim: PlanClaim; archive: Archive };
type Reuse =
  | { kind: "carry"; origin: Origin; dependencies: Digest; refs: readonly Evidence[] }
  | { kind: "open"; why: readonly Why[] };
type ReplayInputs = Inputs & {
  proofs?: ProofCache;
  requestDigest: Digest;
  fresh: boolean;
  run: string;
};
function open(detail: string): Reuse {
  return { kind: "open", why: [reason(detail)] };
}
function sealed(archive: Archive) {
  const { seal, report } = archive;
  return (
    !archive.missing.length &&
    archive.manifest === hashBytes(Buffer.concat([bytes(seal), Buffer.from("\n")])) &&
    seal.run === report.run &&
    seal.id === report.id &&
    seal.report === hashBytes(Buffer.concat([bytes(report), Buffer.from("\n")]))
  );
}
function knownProof(ctx: Inputs & { proofs?: ProofCache }, a: Archive) {
  return ctx.proofs?.get(a.manifest) ?? ctx.store?.verifiedProof?.(a);
}
const proof = Effect.fn("tenet.check.proof")(function* (
  a: Archive,
  ctx: Inputs & { proofs?: ProofCache },
) {
  const cache = ctx.proofs;
  const hit = knownProof(ctx, a);
  if (hit) return hit;
  if (!sealed(a)) return yield* problem("Invalid seal");
  const doc = yield* parse(ChecklistDoc, yield* a.get(a.seal.document));
  const roots = yield* parse(Roots, yield* a.get(a.seal.dependencyRoots));
  if (
    doc.phase !== "closed" ||
    doc.run !== a.report.run ||
    doc.identity !== a.seal.identity ||
    doc.plan !== a.report.plan ||
    fingerprint([doc.claims, doc.findings, doc.rows]) !==
      fingerprint([a.report.claims, a.report.findings, a.report.rows])
  )
    return yield* problem("Inconsistent proof");
  cache?.set(a.manifest, { doc, roots });
  return { doc, roots };
});
const compare = Effect.fnUntraced(function* (
  ctx: CurrentInputs,
  c: Claim,
  doc: ChecklistDoc,
  roots: Roots,
) {
  const entry = roots.claims.find((r) => r.id === c.id);
  if (!entry || entry.root !== c.dependencies) return yield* problem("Missing dependency root");
  const prior = yield* parse(DependencyManifest, yield* ctx.archive.get(entry.record));
  if (claimRoot(prior) !== entry.root) return yield* problem("Invalid dependency root");
  const refs = yield* parse(Observations, yield* ctx.archive.get(entry.observations));
  if (!c.origin && fingerprint(refs) !== fingerprint(observations(doc, c)))
    return yield* problem("Unbound observations");
  const next = yield* Effect.scoped(
    Effect.gen(function* () {
      const comparisons = yield* historyInputs(refs, ctx.store);
      if (!comparisons) return yield* problem("Missing history seal");
      return yield* dependencies({ ...ctx, comparisons }, ctx.claim, refs);
    }),
  );
  return differences(prior, next, entry.root, ctx);
});
function differences(
  prior: DependencyManifest,
  next: DependencyManifest,
  root: Digest,
  ctx: Inputs,
) {
  if (prior.closed && next.closed && claimRoot(next) === root) return [];
  const why = delta(prior.facts, next.facts).map((change) => {
    if (change.kind !== "probe" || !change.before || !change.after) return change;
    const target = ctx.menu.targets.find((t) => change.key.startsWith(t.id + "/"));
    if (!target) return change;
    const detail = ctx.probes.reason?.(target.id) ?? "receipt changed";
    return { ...change, detail: target.tool + " " + detail };
  });
  if (!prior.closed || !next.closed) why.push(reason("Unresolved dependency boundary"));
  if (!why.length) why.push(reason("Changed input identity"));
  return why;
}
function eligible(c: Claim, rule: PlanClaim) {
  return (
    c.complete && c.settled && !c.gaps.length && c.evidence.length && rule.disposition === "review"
  );
}
function supported(doc: ChecklistDoc, c: Claim, rule: PlanClaim, plan: Inputs["plan"]) {
  if (c.state === "unaffected") return rule.disposition === "unaffected";
  if (!eligible(c, rule)) return false;
  const refs = doc.evidence.filter((e) => e.claim === c.id);
  if (
    !exact(
      c.evidence,
      refs.map((e) => e.id),
    )
  )
    return false;
  if (c.state === "fail" || c.findings.length) {
    return c.findings.some((id) =>
      doc.findings.some(
        (f) =>
          f.id === id &&
          f.blocking === (c.state === "fail") &&
          f.claims.includes(c.id) &&
          f.confirmedBy.length > 0 &&
          f.confirmedBy.every(
            (k) =>
              doc.decisions.some((d) => d.id === k) ||
              doc.settledProbes.some((p) => p.object === k),
          ),
      ),
    );
  }
  if (c.origin) return c.state === "unchanged";
  if (rule.binding.kind !== "semantic")
    return c.required.length > 0 && c.receipts.length === c.required.length;
  return supportedPass(doc, plan, rule, c);
}
function matches({ archive, claim }: CurrentInputs, prior: PriorClaim) {
  const c = prior.claim;
  if (
    prior.manifest !== archive.manifest ||
    prior.run !== archive.report.run ||
    prior.proof !== archive.seal.proofs ||
    claim.id !== c.id ||
    archive.report.stale
  )
    return false;
  return true;
}
export const validatePrior = Effect.fn("tenet.check.validatePrior")(
  function* (ctx: CurrentInputs, prior: PriorClaim): Effect.fn.Return<Reuse, CheckError> {
    const { archive, claim } = ctx,
      c = prior.claim;
    if (!matches(ctx, prior)) return open("Missing or stale proof");
    const { doc, roots } = yield* proof(archive, ctx);
    if (!doc.claims.some((v) => v.id === c.id && fingerprint(v) === fingerprint(c)))
      return open("Inconsistent prior");
    if (c.findings.length) return open("Reconcile prior findings against the current baseline");
    if (!c.dependencies) return open("Previous " + c.state + " requires review");
    const why = yield* compare(ctx, c, doc, roots);
    if (
      !["pass", "unchanged"].includes(c.state) ||
      !supported(doc, c, claim, ctx.plan) ||
      !covered(ctx.plan, c)
    )
      why.push(reason("Previous " + c.state + " requires review"));
    if (why.length) return { kind: "open", why };
    const origin = c.origin ?? {
      run: prior.run,
      claim: c.id,
      manifest: prior.manifest,
      evidence: c.evidence,
    };
    const refs = doc.evidence
      .filter((e) => e.claim === c.id)
      .map((e, i) => ({ ...e, id: origin.evidence[i] ?? e.id }));
    return { kind: "carry", origin, dependencies: c.dependencies, refs };
  },
  Effect.catch(() => Effect.succeed(open("Missing or damaged evidence"))),
);
function replayable(ctx: ReplayInputs, a: Archive) {
  const { report: r, seal } = a;
  if (
    !r.verification ||
    ctx.fresh ||
    seal.requestDigest !== ctx.requestDigest ||
    r.stale ||
    !r.complete ||
    r.end !== "finished" ||
    ![0, 1].includes(r.exit) ||
    r.plan !== ctx.plan.id
  )
    return false;
  return true;
}
const ready = Effect.fnUntraced(function* (ctx: ReplayInputs, a: Archive, doc: ChecklistDoc) {
  for (const p of doc.settledProbes) {
    const state = yield* ctx.probes.peek(p.target).pipe(Effect.mapError((e) => problem(e.message)));
    if (state.state !== "settled" || state.object !== p.object) return false;
    if (!ctx.store?.verifiedProof?.(a)) yield* verifyReceipt(a, p.target, p.object);
  }
  if (ctx.menu.targets.some((t) => t.required && !doc.settledProbes.some((p) => p.target === t.id)))
    return false;
  return true;
});
const replayClaim = Effect.fnUntraced(function* (
  ctx: CurrentInputs,
  doc: ChecklistDoc,
  roots: Roots,
) {
  const c = doc.claims.find((c) => c.id === ctx.claim.id);
  if (!c || !supported(doc, c, ctx.claim, ctx.plan)) return false;
  if (c.state === "unaffected") return true;
  if (!covered(ctx.plan, c)) return false;
  if (!c.dependencies) return c.state === "fail";
  return !(yield* compare(ctx, c, doc, roots)).length;
});
export const validateReplay = Effect.fn("tenet.check.validateReplay")(
  function* (ctx: ReplayInputs, a: Archive): Effect.fn.Return<Op | null, CheckError> {
    const { report: r } = a;
    if (!replayable(ctx, a)) return null;
    const { doc, roots } = yield* proof(a, ctx);
    if (!aligned(ctx, doc, r)) return null;
    if (!(yield* ready(ctx, a, doc))) return null;
    for (const claim of ctx.plan.claims) {
      if (!(yield* replayClaim({ ...ctx, claim, archive: a }, doc, roots))) return null;
    }
    return host(
      ctx.run,
      { kind: "replay", source: r.run, seal: a.manifest, proof: doc },
      yield* Clock.currentTimeMillis,
      ["replay", a.manifest],
    );
  },
  Effect.catch(() => Effect.succeed(null)),
);

function aligned(ctx: ReplayInputs, doc: ChecklistDoc, r: Archive["report"]) {
  return (
    inventory(ctx.plan, doc) &&
    doc.rows.length &&
    !r.gaps.length &&
    r.exit === Number(doc.findings.some((f) => f.blocking))
  );
}
