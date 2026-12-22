import { Effect } from "effect";
import type { PlanClaim } from "../../contracts/index.ts";
import type { Digest } from "../../snapshot/index.ts";
import type { ProbeReceipt } from "../../tools/index.ts";
import { settleEscalation } from "./recheck.ts";
import type { Startup } from "../checklist/commands.ts";
import { failure, problem } from "../evidence/check-errors.ts";
import type { Archive, PriorClaim } from "../history/sealed-run.ts";
import { verifyReceipt } from "../history/run-store.ts";
import { pendingRequiredTargets } from "../checklist/probes.ts";
import { targeted } from "./recheck-policy.ts";
import { reason } from "../history/invalidation.ts";
import { validatePrior, validateReplay } from "../history/reuse.ts";
import { type Run, commit } from "./dispatch.ts";
import type { ChecklistDoc } from "../checklist/checklist-document.ts";

const validatedHits = Effect.fnUntraced(function* (run: Run, doc: ChecklistDoc) {
  const hits: { target: Digest; object: Digest; receipt: ProbeReceipt }[] = [];
  if (run.fresh || !run.probes.validate) return hits;
  for (const target of pendingRequiredTargets(doc)) {
    const state = yield* run.probes.peek(target).pipe(Effect.mapError(failure));
    if (state.state !== "settled" || !state.hit) continue;
    const { object } = state;
    const receipt = yield* verifyReceipt(run.store, target, object);
    hits.push({ target, object, receipt });
  }
  yield* run.store.rememberProbes(
    hits.map(({ target, object }) => ({ target, object, hit: true })),
  );
  return hits;
});
const prepare = Effect.fnUntraced(function* (run: Run) {
  const { store, plan, session, fresh } = run;
  const entries: Startup[] = [];
  const candidates =
    fresh || plan.claims.every((c) => c.disposition === "unaffected")
      ? []
      : yield* store.priors(plan, run.previous).pipe(Effect.catch(() => Effect.succeed([])));
  const byClaim = new Map(candidates.map((item) => [item.claim.id, item]));
  const archives = new Map<string, Archive | null>();
  if (run.previous) archives.set(run.previous.report.run, run.previous);
  const doc = yield* session.snapshot();
  const pending = new Set(doc.claims.filter((c) => c.state === "pending").map((c) => c.id));
  for (const claim of plan.claims) {
    if (!pending.has(claim.id)) continue;
    if (claim.disposition === "unaffected" && claim.reason) {
      entries.push({ kind: "unaffected", claim: claim.id, reason: claim.reason, proof: plan.id });
      continue;
    }
    const prior = byClaim.get(claim.id);
    entries.push(
      targeted({ request: run.recheck, plan: plan.id, claim }) ??
        (yield* validatePriorClaim(run, archives, prior, claim)),
    );
  }
  if (!entries.length) return;
  const hits = yield* validatedHits(run, doc);
  yield* commit(run, { kind: "prepare", hits, entries }).pipe(
    Effect.withSpan("tenet.check.settleHits"),
  );
});
function validateCandidates(run: Run) {
  return run.fresh || !run.probes.validate
    ? Effect.void
    : run.probes.validate().pipe(Effect.mapError(failure));
}

export const seed = Effect.fn("tenet.check.seed")(function* (run: Run) {
  const { lease, previous, session } = run;
  const doc = yield* session.snapshot();
  if (doc.identity !== lease.identity || doc.run !== lease.run || doc.plan !== run.plan.id)
    return yield* problem("Wrong session identity");
  const escalation = run.recheck?.escalation;
  if (escalation) return yield* settleEscalation(run, escalation);
  yield* validateCandidates(run);
  if (previous && !doc.version && (yield* replay(run, previous))) return previous.report.run;
  if (doc.phase !== "open") return null;
  yield* prepare(run);
  return null;
});
const replay = Effect.fnUntraced(function* (run: Run, previous: Archive) {
  const { lease, session } = run;
  const op = yield* validateReplay({ ...run, run: lease.run }, previous);
  if (op && op.command.kind === "replay") {
    yield* run.store.rememberProbes(op.command.proof.settledProbes);
    const reply = yield* session.commit(op);
    if (!reply.ok) return yield* problem("Failed replay");
    return true;
  }
  return false;
});
const validatePriorClaim = Effect.fnUntraced(function* (
  run: Run,
  archives: Map<string, Archive | null>,
  prior: PriorClaim | undefined,
  claim: PlanClaim,
) {
  if (prior && !archives.has(prior.run))
    archives.set(
      prior.run,
      yield* run.store.read(prior.run).pipe(Effect.catch(() => Effect.succeed(null))),
    );
  const archive = prior && archives.get(prior.run);
  const result = prior && archive ? yield* validatePrior({ ...run, archive, claim }, prior) : null;
  if (result?.kind === "carry")
    return { ...result, kind: "reuse", claim: claim.id } satisfies Startup;
  const why = result
    ? result.why
    : [reason(run.fresh ? "Explicit --fresh" : "No verified prior assessment")];
  return { kind: "invalidate", claim: claim.id, why } satisfies Startup;
});
