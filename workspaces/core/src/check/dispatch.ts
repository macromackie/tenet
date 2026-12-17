import { Clock, Effect } from "effect";
import { diff, Manifest, type Digest } from "../snapshot/index.ts";
import { gap } from "./plan.ts";
import { brief } from "./briefing.ts";
import { host, type Command, type Startup } from "./commands.ts";
import { type Inputs } from "./dependencies.ts";
import { type CheckError, failure, parse, problem } from "./errors.ts";
import { type Archive, type Lease } from "./history.ts";
import {
  type Session,
  verifyReceipt,
  type RunStoreShape,
  type CoordinatorShape,
  type ReviewJob,
} from "./ports.ts";

import { reason } from "./invalidation.ts";
import { validatePrior, validateReplay, type ProofCache } from "./reuse.ts";
import type { End } from "./report.ts";
export type Run = Inputs & {
  lease: Lease;
  store: RunStoreShape;
  previous: Archive | null;
  session: Session;
  job: ReviewJob;
  coordinator: CoordinatorShape;
  fresh: boolean;
  requestDigest: Digest;
  joins: () => number;
  proofs: ProofCache;
  phases: import("./phases.ts").Phases;
};
export const commit = Effect.fn("tenet.check.commit")(function* (run: Run, cmd: Command) {
  const reply = yield* run.session.commit(host(run.lease.run, cmd, yield* Clock.currentTimeMillis));
  if (!reply.ok) return yield* problem(reply.errors.join(", "));
});
type Bindings = ReviewJob["initial"]["settledProbes"];
const pin = Effect.fnUntraced(function* (store: RunStoreShape, bindings: Bindings) {
  if (store.rememberProbes) return yield* store.rememberProbes(bindings);
  for (const p of bindings) yield* store.rememberProbe(p.target, p.object);
});

const validatedHits = Effect.fnUntraced(function* (r: Run, doc: ReviewJob["initial"]) {
  const hits: {
    target: Digest;
    object: Digest;
    receipt: import("../tools/index.ts").ProbeReceipt;
  }[] = [];
  if (r.fresh || !r.probes.validate) return hits;
  for (const target of doc.activity.targets) {
    if (doc.settledProbes.some((p) => p.target === target)) continue;
    const state = yield* r.probes.peek(target).pipe(Effect.mapError(failure));
    if (state.state !== "settled" || !state.hit) continue;
    const { object } = state;
    const receipt = yield* verifyReceipt(r.store, target, object);
    hits.push({ target, object, receipt });
  }
  yield* pin(
    r.store,
    hits.map(({ target, object }) => ({ target, object, hit: true })),
  );
  return hits;
});
const prepare = Effect.fnUntraced(function* (r: Run) {
  const { store, plan, session, fresh } = r;
  const entries: Startup[] = [];
  const prior =
    fresh || plan.claims.every((c) => c.disposition === "unaffected")
      ? []
      : yield* store.priors(plan, r.previous).pipe(Effect.catch(() => Effect.succeed([])));
  const archives = new Map<string, Archive | null>();
  if (r.previous) archives.set(r.previous.report.run, r.previous);
  const doc = yield* session.snapshot();
  const claims = new Map(doc.claims.map((c) => [c.id, c]));
  for (const claim of plan.claims) {
    const c = claims.get(claim.id);
    if (!c || c.state !== "pending") continue;
    if (claim.disposition === "unaffected" && claim.reason) {
      entries.push({ kind: "unaffected", claim: c.id, reason: claim.reason, proof: plan.id });
      continue;
    }
    entries.push(yield* investigate(r, archives, prior, claim));
  }
  const hits = yield* validatedHits(r, doc);
  yield* commit(r, { kind: "prepare", hits, entries, authorized: r.coordinator.authorized }).pipe(
    Effect.withSpan("tenet.check.settleHits"),
  );
});
function validateCandidates(r: Run) {
  return r.fresh || !r.probes.validate
    ? Effect.void
    : r.probes.validate().pipe(Effect.mapError(failure));
}

export const seed = Effect.fn("tenet.check.seed")(function* (r: Run) {
  const { lease, previous, session } = r;
  const doc = yield* session.snapshot();
  if (doc.identity !== lease.identity || doc.run !== lease.run || doc.plan !== r.plan.id)
    return yield* problem("Wrong session identity");
  yield* validateCandidates(r);
  if (previous && !doc.version && (yield* replay(r, previous))) return previous.report.run;
  if (doc.phase !== "open") return null;
  if (doc.claims.some((c) => c.state === "pending")) yield* prepare(r);
  return null;
});
const replay = Effect.fnUntraced(function* (r: Run, previous: Archive) {
  const { lease, session } = r;
  const op = yield* validateReplay({ ...r, run: lease.run }, previous);
  if (op && op.command.kind === "replay") {
    yield* pin(r.store, op.command.proof.settledProbes);
    const reply = yield* session.commit(op);
    if (!reply.ok) return yield* problem("Failed replay");
    return true;
  }
  return false;
});
function visiblePrevious(r: Run) {
  return !r.fresh && r.previous?.seal.trust === r.verifier.trust ? r.previous : null;
}
export const packet = Effect.fn("tenet.check.packet")(function* (r: Run) {
  const { store, lease } = r;
  const previous = visiblePrevious(r);
  const saved = yield* store.packet?.(lease) ?? Effect.succeed(null);
  if (saved) return { digest: saved, content: new TextDecoder().decode(yield* store.get(saved)) };
  const doc = yield* r.session.snapshot();
  const open = r.session.opening?.(doc);
  const old = previous
    ? yield* parse(Manifest, yield* previous.get(previous.seal.head))
    : r.project.base.snapshot.manifest;
  const delta = diff(old, r.project.head.snapshot.manifest);
  const files = previous ? { changes: delta } : { changes: [], git: delta };
  const pointers = yield* priorPointers(previous, store);
  const content = yield* brief(
    {
      ...files,
      scope: r.plan.scope,
      prior: previous?.report ?? null,
      rows: doc.rows,
      pointers,
      open,
    },
    (s) => r.coordinator.count(s),
  );
  const digest = yield* store.put(new TextEncoder().encode(content));
  if (store.packet) yield* store.packet(lease, digest);
  return { digest, content };
});
export const receive = Effect.fn("tenet.check.receive")(function* (
  r: Run,
  id: Digest,
  wait: boolean,
) {
  const settled = yield* (wait ? r.probes.await(id) : r.probes.peek(id)).pipe(
    Effect.mapError(failure),
  );
  if (settled.state !== "settled") return;
  const op = yield* r.job.commitProbe(id, settled);
  const result = yield* r.session.commit(op);
  if (!result.ok) return yield* problem(result.errors.join(", "));
});
function failed(e: CheckError): End {
  return e.code === "budget"
    ? "budget"
    : e.code === "cancelled"
      ? "cancelled"
      : e.code === "deadline"
        ? "deadline"
        : "failed";
}
const incomplete = Effect.fnUntraced(function* (
  r: Run,
  e: CheckError,
): Effect.fn.Return<End, CheckError> {
  if (!["provider", "turn_limit", "abandoned"].includes(e.code)) return failed(e);
  yield* commit(r, { kind: "gap", gap: gap(null, e.message, e.code), part: null });
  return "finished";
});
export const dispatch = Effect.fn("tenet.check.dispatch")(function* (
  r: Run,
  content: string | null,
): Effect.fn.Return<End, CheckError> {
  const { session } = r;
  const doc = yield* session.snapshot();
  if (doc.phase === "closed") return "finished";
  const targets = doc.activity.targets.filter(
    (t) => !doc.settledProbes.some((p) => p.target === t),
  );
  const work = Effect.forEach(targets, (id) => receive(r, id, true), {
    concurrency: 8,
    discard: true,
  });
  const review =
    content === null
      ? Effect.succeed("finished" as const)
      : session.coordinate(content).pipe(
          Effect.as("finished" as const),
          Effect.catch((e) => incomplete(r, e)),
        );
  const remaining = r.lease.deadlineMs - (yield* Clock.currentTimeMillis);
  if (remaining <= 0) return "deadline";
  const both = Effect.all([work, review], { concurrency: 2 }).pipe(Effect.map(([, end]) => end));
  return yield* both.pipe(
    Effect.timeoutOrElse({
      duration: remaining,
      orElse: () => Effect.succeed("deadline" as const),
    }),
  );
});

function links(previous: Archive | null) {
  const pointers =
    previous?.links.map(({ worker, conversation, entry, call, artifact }) => ({
      run: previous.report.run,
      finding: null,
      location: null,
      worker,
      conversation,
      entry,
      call,
      artifact,
    })) ?? [];
  return pointers;
}
const investigate = Effect.fnUntraced(function* (
  r: Run,
  archives: Map<string, Archive | null>,
  prior: readonly import("./history.ts").PriorClaim[],
  claim: Run["plan"]["claims"][number],
) {
  const { store, fresh } = r;
  const c = claim;
  const p = prior.find((p) => p.claim.id === c.id);
  if (p && !archives.has(p.run))
    archives.set(p.run, yield* store.read(p.run).pipe(Effect.catch(() => Effect.succeed(null))));
  const archive = p && archives.get(p.run);
  const result = p && archive ? yield* validatePrior({ ...r, archive, claim }, p) : null;
  if (result?.kind === "carry") {
    return { ...result, kind: "reuse", claim: c.id } satisfies Startup;
  } else {
    const why = result?.why ?? [unavailable(fresh)];
    return { kind: "invalidate", claim: c.id, why } satisfies Startup;
  }
});

function unavailable(fresh: boolean) {
  return reason(fresh ? "Explicit --fresh" : "No verified prior assessment");
}

const priorPointers = Effect.fnUntraced(function* (a: Archive | null, store: RunStoreShape) {
  const pointers = links(a);
  if (a)
    for (const run of a.origins) {
      const source = yield* store.read(run).pipe(Effect.catch(() => Effect.succeed(null)));
      if (
        source?.seal.trust === a.seal.trust &&
        a.report.claims.some((c) => c.origin?.run === run && c.origin.manifest === source.manifest)
      )
        pointers.push(...links(source));
    }
  return pointers;
});
