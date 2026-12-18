import { Clock, Effect, Schema } from "effect";
import { changedSince, Digest, type Json, type Snapshot } from "../snapshot/index.ts";
import { Limits } from "../tools/index.ts";
import { bytes } from "./identity.ts";
import { claimRoot, dependencies, rowRoots, Roots, type Inputs } from "./dependencies.ts";
import { commit, receive, type Run } from "./dispatch.ts";
import { problem, failure, parse } from "./errors.ts";
import type { RunStoreShape } from "./ports.ts";
import type { Claim, ChecklistDoc } from "./types.ts";
import { observations } from "./seen.ts";
import { report, withAddedLines, type End } from "./report.ts";
import { disclosure, privateInput } from "./disclosure.ts";
import { gap } from "./plan.ts";
export const Proofs = Schema.Struct({
  sources: Schema.optionalKey(Schema.Array(Digest)),
  trust: Digest,
  limits: Limits,
  base: Digest,
  head: Digest,
  seed: Schema.NullOr(Digest),
  policy: Schema.Struct({ base: Digest, head: Digest }),
  verifier: Digest,
});
export type Proofs = typeof Proofs.Type;
type Sink = Pick<RunStoreShape, "put" | "putSources">;
function put(store: Sink, value: Json) {
  return store.put(bytes(value));
}

const snapshot = Effect.fn("tenet.check.stageSnapshot")(function* (
  store: Sink,
  view: Snapshot,
  sensitive: ReturnType<typeof disclosure>,
  sources: Digest[],
  phases: Run["phases"],
) {
  const files = new Map<Digest, Uint8Array>();
  let size = 0;
  for (const { entry, path } of view.manifest.members) {
    if (!entry) continue;
    const action = sensitive(path, entry.hash);
    if (action === "skip") continue;
    const data = yield* view.bytes(entry.hash).pipe(Effect.mapError(failure));
    if (action === "refuse" || privateInput(path, data))
      return yield* problem("Refusing to retain sensitive source: " + path, "disclosure");
    if (action === "inspect") continue;
    files.set(entry.hash, data);
    size += data.byteLength;
    phases.bytes += data.byteLength;
    if (size >= 8 * 1024 * 1024) {
      sources.push(yield* store.putSources(files));
      files.clear();
      size = 0;
    }
  }
  if (files.size) sources.push(yield* store.putSources(files));
  return yield* put(store, view.manifest);
});
export const stage = Effect.fn("tenet.check.stage")(function* (
  r: Inputs & Pick<Run, "phases">,
  store: RunStoreShape,
  limits: Limits,
) {
  const { project, verifier } = r;
  const sensitive = disclosure();
  const sources: Digest[] = [];
  const staged = new Map<Digest, Digest>();
  const stageView = Effect.fnUntraced(function* (view: Snapshot) {
    const prior = staged.get(view.id);
    if (prior) return prior;
    const id = yield* snapshot(store, view, sensitive, sources, r.phases);
    staged.set(view.id, id);
    return id;
  });
  const proofs: Proofs = {
    sources,
    trust: verifier.trust,
    limits,
    base: yield* stageView(project.base.snapshot),
    seed: project.seed ? yield* stageView(project.seed.snapshot) : null,
    head: yield* stageView(project.head.snapshot),
    policy: {
      base: yield* put(store, project.base.policy),
      head: yield* put(store, project.head.policy),
    },
    verifier: yield* put(store, verifier),
  };
  return {
    plan: yield* put(store, r.plan),
    menu: yield* put(store, r.menu),
    proofs: yield* put(store, proofs),
  };
});
type Staged = Effect.Success<ReturnType<typeof stage>>;
function reusable(c: Claim) {
  return (
    c.complete &&
    c.settled &&
    ["pass", "unchanged"].includes(c.state) &&
    !c.gaps.length &&
    (!c.origin || !!c.dependencies)
  );
}
const originRoots = Effect.fnUntraced(function* (r: Run, run: string) {
  const a = r.previous?.report.run === run ? r.previous : yield* r.store.read(run);
  return (
    r.store.verifiedProof?.(a)?.roots ?? (yield* parse(Roots, yield* a.get(a.seal.dependencyRoots)))
  );
});
const records = Effect.fn("tenet.check.stageClaims")(function* (r: Run, doc: ChecklistDoc) {
  const originals = new Map<string, Roots>();
  const carried = new Set<Digest>();
  const claims = [];
  const entries = [];
  const rules = new Map(r.plan.claims.map((rule) => [rule.id, rule]));
  for (const c of doc.claims) {
    const rule = rules.get(c.id);
    if (!rule) return yield* problem("Unknown claim");
    if (!reusable(c)) {
      claims.push(c);
      continue;
    }
    if (c.origin) {
      const run = c.origin.run;
      let archived = originals.get(run);
      if (!archived) {
        archived = yield* originRoots(r, run);
        originals.set(run, archived);
      }
      const entry = archived.claims.find((x) => x.id === c.id);
      if (!entry || entry.root !== c.dependencies) return yield* problem("Invalid origin proof");
      carried.add(entry.observations).add(entry.record);
      entries.push(entry);
      claims.push(c);
      continue;
    }
    const refs = observations(doc, c);
    const manifest = yield* dependencies(r, rule, refs);
    if (!manifest.closed) {
      claims.push(c);
      continue;
    }
    const root = claimRoot(manifest);
    entries.push({
      id: c.id,
      root,
      record: yield* put(r.store, manifest),
      observations: yield* put(r.store, refs),
    });
    claims.push({ ...c, dependencies: root });
  }
  if (carried.size) yield* r.store.stage(r.lease, [...carried]);
  const roots: Roots = { claims: entries, rows: rowRoots(r.plan, entries) };
  return { doc: { ...doc, claims }, dependencyRoots: yield* put(r.store, roots) };
});
const finish = Effect.fnUntraced(function* (r: Run, end: End) {
  const { session } = r;
  const spend = yield* session.stop();
  yield* r.probes.drain().pipe(Effect.mapError(failure));
  const doc = yield* session.snapshot();
  if (doc.phase === "closed") return;
  for (const t of doc.activity.targets)
    if (!doc.settledProbes.some((p) => p.target === t)) yield* receive(r, t, false);
  yield* commit(r, { kind: "meter", spend });
  if (end === "finished" && (yield* Clock.currentTimeMillis) >= r.lease.deadlineMs)
    end = "deadline";
  const gaps = end === "finished" ? [] : [gap(null, "Run ended early (" + end + ")", end)];
  const emptyBase =
    !r.project.comparisonGaps.length && !r.project.base.snapshot.manifest.members.length;
  yield* commit(r, { kind: "close", end, gaps, emptyBase });
});
function timingAttributes({ requests, ...elapsed }: import("./diagnostics.ts").Timings) {
  return { ...elapsed, requests: requests.length };
}

export const finalize = Effect.fn("tenet.check.publish")(function* (
  r: Run,
  staged: Staged,
  end: End,
  replayedFrom: string | null,
  packet: Digest | null,
  assessment?: import("./audit.ts").Assessment,
) {
  yield* finish(r, end);
  const snapshot = yield* withAddedLines({ project: r.project, doc: yield* r.session.snapshot() });
  const { doc, dependencyRoots } = yield* records(r, snapshot);
  const entries = yield* r.session.close();
  const stale = yield* changedSince(r.project.revision).pipe(Effect.mapError(failure));
  const objects = yield* stageEvidence(r, doc, assessment);
  const now = yield* Clock.currentTimeMillis;
  if (end === "finished" && now >= r.lease.deadlineMs) end = "deadline";
  const result = yield* report({
    project: r.project,
    plan: r.plan,
    lease: r.lease,
    doc,
    end,
    stale,
    replayedFrom,
    elapsedMs: Math.max(0, now - r.lease.startedMs),
    joins: r.joins(),
    maintenance: assessment?.report,
    diagnostics: yield* diagnostics(r, doc),
  });
  const origins = [...new Set(doc.claims.flatMap((c) => c.origin?.run ?? []))].sort();
  const timings = r.phases.timings(r.session.timings?.() ?? []);
  yield* Effect.annotateCurrentSpan({
    ...timingAttributes(timings),
    run: doc.run,
    exit: result.exit,
    elapsedMs: result.elapsedMs,
    tokens: result.spend.tokens,
  });
  return yield* r.store.publish(r.lease, {
    ...staged,
    requestDigest: r.requestDigest,
    doc: { ...doc, timings },
    report: result,
    entries,
    packet,
    dependencyRoots,
    origins,
    objects,
  });
});

const diagnostics = Effect.fnUntraced(function* (r: Run, doc: ChecklistDoc) {
  const counters = r.store.counters?.();
  if (counters?.summaryMisses) {
    yield* Effect.annotateCurrentSpan("summary.misses", JSON.stringify(counters.summaryMisses));
    yield* Effect.logDebug("Summary misses by query and cause", counters.summaryMisses);
  }
  return r.phases.diagnostics({
    doc,
    project: r.project,
    session: r.session.diagnostics?.(),
    counters,
    limitations: doc.settledProbes.filter(
      (p) =>
        p.hit && r.store.verifiedReceipt?.(p.object)?.disposition === "deterministic-limitation",
    ).length,
  });
});

const stageEvidence = Effect.fn("tenet.check.stageEvidence")(function* (
  r: Run,
  doc: ChecklistDoc,
  assessment?: import("./audit.ts").Assessment,
) {
  const objects = [...doc.evidence.map((e) => e.excerpt), ...(assessment?.objects ?? [])];
  yield* r.store.stage(r.lease, objects);
  if (r.probes.fence)
    yield* r.probes.fence(doc.settledProbes.map((p) => p.target)).pipe(Effect.mapError(failure));
  return objects;
});
