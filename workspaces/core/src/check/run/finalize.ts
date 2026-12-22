import type { Assessment } from "./audit.ts";
import { Clock, Effect } from "effect";
import { changedSince, type Digest } from "../../snapshot/index.ts";
import { retainFailures } from "./recheck-policy.ts";
import { commit, settle, type Run } from "./dispatch.ts";
import { failure } from "../evidence/check-errors.ts";
import type { EntryLink } from "../history/sealed-run.ts";
import type { ChecklistDoc } from "../checklist/checklist-document.ts";
import { report, withAddedLines } from "./report.ts";
import type { Timings } from "../checklist/diagnostics.ts";
import type { CheckReport } from "../history/report-schemas.ts";
import type { End } from "../history/report-invariants.ts";
import { gap } from "../checklist/initial-checklist.ts";
import type { Staged } from "./stage-inputs.ts";
import { stageClaims } from "./stage-claims.ts";

const finish = Effect.fnUntraced(function* (run: Run, end: End) {
  const { session } = run;
  const spend = yield* session.stop();
  yield* run.probes.drain().pipe(Effect.mapError(failure));
  const doc = yield* session.snapshot();
  if (doc.phase === "closed") return;

  const pending = new Set([...doc.activity.targets, ...run.requested]);
  for (const probe of doc.settledProbes) pending.delete(probe.target);
  const ready = [];
  for (const target of pending) {
    const settled = yield* run.probes.peek(target).pipe(Effect.mapError(failure));
    if (settled.state === "settled") ready.push({ target, settled });
  }
  yield* settle(run, ready);

  yield* commit(run, { kind: "meter", spend });
  if (end === "finished" && (yield* Clock.currentTimeMillis) >= run.lease.deadlineMs)
    end = "deadline";
  const gaps = end === "finished" ? [] : [gap(null, "Run ended early (" + end + ")", end)];
  const emptyBase =
    !run.project.comparisonGaps.length && !run.project.base.snapshot.manifest.members.length;
  const failures = run.recheck
    ? retainFailures({ request: run.recheck, doc: yield* session.snapshot() })
    : [];
  yield* commit(run, { kind: "close", end, gaps, emptyBase, failures });
});

function publicationAttributes(
  { requests, ...elapsed }: Timings,
  run: string,
  result: CheckReport,
) {
  return {
    ...elapsed,
    requests: requests.length,
    run,
    exit: result.exit,
    elapsedMs: result.elapsedMs,
    tokens: result.spend.tokens,
  };
}

export const finalize = Effect.fn("tenet.check.publish")(function* (
  run: Run,
  staged: Staged,
  end: End,
  replayedFrom: string | null,
  packet: Digest | null,
  assessment?: Assessment,
) {
  yield* finish(run, end);
  const closed = yield* run.session.snapshot();
  const snapshot = yield* withAddedLines({ project: run.project, doc: closed });
  const { doc, dependencyRoots } = yield* stageClaims(run, snapshot);
  const entries = yield* run.session.close();

  const checkout = changedSince(run.project.revision).pipe(Effect.mapError(failure));
  const evidence = stageEvidence(run, doc, entries, assessment);
  const [stale, objects] = yield* Effect.all([checkout, evidence], { concurrency: 2 });

  const now = yield* Clock.currentTimeMillis;
  if (end === "finished" && now >= run.lease.deadlineMs) end = "deadline";
  const result = yield* report({
    ...run,
    doc,
    end,
    stale,
    replayedFrom,
    elapsedMs: Math.max(0, now - run.lease.startedMs),
    joins: run.joins(),
    maintenance: assessment?.report,
    diagnostics: yield* diagnostics(run, doc),
  });

  const origins = [...new Set(doc.claims.flatMap((claim) => claim.origin?.run ?? []))].sort();
  const timings = run.phases.timings(run.session.timings?.() ?? []);
  yield* Effect.annotateCurrentSpan(publicationAttributes(timings, doc.run, result));
  return yield* run.store.publish(run.lease, {
    ...staged,
    requestDigest: run.requestDigest,
    doc: { ...doc, timings },
    report: result,
    entries,
    packet,
    dependencyRoots,
    origins,
    objects,
  });
});

const diagnostics = Effect.fnUntraced(function* (run: Run, doc: ChecklistDoc) {
  const counters = run.store.counters?.();
  if (counters?.summaryMisses) {
    yield* Effect.annotateCurrentSpan("summary.misses", JSON.stringify(counters.summaryMisses));
    yield* Effect.logDebug("Summary misses by query and cause", counters.summaryMisses);
  }
  return run.phases.diagnostics({
    doc,
    project: run.project,
    session: run.session.diagnostics?.(),
    counters,
    limitations: doc.settledProbes.filter(
      (probe) =>
        probe.hit &&
        run.store.verifiedReceipt?.(probe.object)?.disposition === "deterministic-limitation",
    ).length,
  });
});

const stageEvidence = Effect.fn("tenet.check.stageEvidence")(function* (
  run: Run,
  doc: ChecklistDoc,
  entries: readonly EntryLink[],
  assessment?: Assessment,
) {
  const excerpts = doc.evidence.map((item) => item.excerpt);
  const objects = [...new Set([...excerpts, ...(assessment?.objects ?? [])])];
  yield* run.store.stage(run.lease, objects);
  if (run.store.closeJournal) yield* run.store.closeJournal(run.lease, { doc, entries });
  if (run.probes.fence)
    yield* run.probes
      .fence(doc.settledProbes.map((probe) => probe.target))
      .pipe(Effect.mapError(failure));
  return objects;
});
