import { Effect } from "effect";
import { captureHistory, fingerprint, type Digest } from "../snapshot/index.ts";
import { trendReport, type Project } from "../contracts/index.ts";
import { opportunities } from "./opportunities.ts";
import { Packet } from "./rubric-evidence.ts";
import { rubricPlan } from "./rubric-plan.ts";
import { auditDigest, bytes } from "./identity.ts";
import { comparison, unavailable, MaintenanceReceipt, storeMaintenance } from "./maintenance.ts";
import { parse, problem } from "./errors.ts";
import { Judgment } from "./rubric.ts";
import { projectResult, type RubricReason } from "./rubric-audit.ts";
import type { Archive } from "./history.ts";
import type { Run } from "./dispatch.ts";
import type { MaintenanceReport } from "./maintenance-report.ts";
import type { End } from "./report.ts";

export const prepareAudit = Effect.fn("tenet.check.prepareAudit")(function* (project: Project) {
  const history = yield* captureHistory(project.revision);
  const testTrends = yield* trendReport(project, history);
  const { subjects, ranked, top, candidateCount, gaps } = yield* opportunities(
    project,
    history,
  ).pipe(
    Effect.catch(() =>
      Effect.succeed({
        subjects: [],
        ranked: [],
        top: [],
        candidateCount: 0,
        gaps: ["Architecture evidence unavailable"],
      }),
    ),
  );
  const plan = yield* rubricPlan(
    project.head.snapshot,
    subjects.filter(
      (s) => s.criterion !== "automation-purpose" && s.criterion !== "extension-locality",
    ),
    ranked,
    project.head,
  ).pipe(
    Effect.catch(() => {
      gaps.push("Rubric unassessed · frozen evidence unavailable");
      return rubricPlan(project.head.snapshot, []);
    }),
  );
  const samples = fingerprint(plan.samples);
  const tasks = plan.tasks.map((t) => t.id);
  const digest = auditDigest({ ...plan, history: history.digest, tasks }, samples);
  return {
    history,
    plan,
    digest,
    summary: { campaigns: top, rankedCampaigns: ranked, candidateCount, samples, testTrends, gaps },
  };
});
type Audit = Effect.Success<ReturnType<typeof prepareAudit>>;

const readPrior = Effect.fnUntraced(function* (archive: Archive) {
  const { scope, run, maintenance, stale, end } = archive.report;
  if (scope !== "all" || stale || end !== "finished" || !maintenance) return null;
  const receipt = yield* parse(MaintenanceReceipt, yield* archive.get(maintenance.receipt));
  return { verified: true, scope, run, seal: archive.manifest, receipt };
});

const compare = Effect.fnUntraced(function* (r: Run, current: MaintenanceReceipt) {
  const recent = r.previous
    ? yield* readPrior(r.previous).pipe(Effect.catch(() => Effect.succeed(null)))
    : null;
  if (recent?.receipt.cohort === current.cohort) return comparison(current, [recent]);
  if (r.store.priorAudit) {
    const archive = yield* r.store.priorAudit({ cohort: current.cohort });
    const prior = archive ? yield* readPrior(archive) : null;
    if (prior) return comparison(current, [prior]);
  }
  if (!recent && r.previous?.report.scope === "all") return unavailable("unavailable-receipt");
  return comparison(
    current,
    [recent].filter((p) => p !== null),
  );
});

export const replaySource = Effect.fnUntraced(function* (r: Run) {
  const { previous, store, requestDigest } = r;
  if (
    r.plan.scope !== "all" ||
    r.fresh ||
    previous?.report.scope !== "changed" ||
    !store.priorAudit
  )
    return previous;
  const audit = yield* store
    .priorAudit({ request: requestDigest })
    .pipe(Effect.catch(() => Effect.succeed(null)));
  return audit ?? previous;
});

const replay = Effect.fnUntraced(function* (archive: Archive, digest: Digest) {
  const prior = yield* readPrior(archive);
  if (!prior || fingerprint(prior.receipt) !== digest) return yield* problem("Missing assessment");
  const ids = prior.receipt.results.flatMap((result) => result.judgments);
  const votes = yield* Effect.forEach(ids, (id) =>
    archive.get(id).pipe(Effect.flatMap((raw) => parse(Judgment, raw))),
  );
  const all: import("./assessment.ts").Judgment[] = [...votes];
  for (const { audit } of prior.receipt.results) {
    if (!audit) continue;
    for (const tier of [audit.fast, audit.decision]) {
      if (votes.some((v) => v.task === tier.task) || "value" in tier) continue;
      const { task, reason, spend } = tier;
      all.push(spend ? { task, reason, spend } : { task, reason });
    }
  }
  return all;
});

function assessor(
  r: Run,
  end: End,
  replayed: string | null,
): import("./ports.ts").Assess | undefined {
  if (replayed) {
    const a = r.previous;
    const receipt = a?.report.maintenance?.receipt;
    if (a && receipt) return () => replay(a, receipt);
    return;
  }
  if (end !== "finished" || !r.coordinator.authorized || !r.session.assess) return;
  const assess = r.session.assess;
  return (tasks) =>
    assess(tasks).pipe(
      Effect.catch((error) =>
        ["provider", "budget", "deadline", "turn_limit"].includes(error.code)
          ? Effect.succeed([])
          : Effect.fail(error),
      ),
    );
}

function fallback(end: End, authorized: boolean): RubricReason {
  if (end === "deadline" || end === "cancelled" || end === "budget") return end;
  return authorized ? "unavailable-endpoint" : "no-provider";
}
const gapsFor = Effect.fnUntraced(function* (
  audit: Audit,
  receipt: MaintenanceReceipt,
  r: Run,
  end: End,
) {
  const gaps = [...audit.summary.gaps];
  const tiers = receipt.results.flatMap((x) => (x.audit ? [x.audit.fast, x.audit.decision] : []));
  const auth = tiers.find((t) => t.reason === "authentication" || t.reason === "authorization");
  if (auth) {
    const count = tiers.filter((t) => t.state === "unattempted" && t.reason === auth.reason).length;
    const { spend } = (yield* r.session.snapshot()).activity;
    const usage =
      spend.actualUsd === undefined || spend.reservedUsd === undefined
        ? ""
        : ` · $${spend.actualUsd.toFixed(2)} actual · $${spend.reservedUsd.toFixed(2)} reserved · $${spend.uncertainUsd.toFixed(2)} uncertain`;
    gaps.push(`Provider ${auth.reason} failed · ${count} unattempted rubric tasks` + usage);
  }
  if (!receipt.tasks.length) gaps.push("Rubric unassessed · no eligible subjects");
  else if (!r.coordinator.authorized) gaps.push("Rubric unassessed · no provider");
  else if (end !== "finished") gaps.push("Rubric unassessed · " + end);
  for (const packet of audit.plan.packets) {
    const missing = Packet.missing(packet);
    if (missing.length)
      gaps.push(packet.criterion + " · missing evidence for " + missing.join(", "));
  }
  return gaps;
});
export const assessAudit = Effect.fn("tenet.check.assessAudit")(function* (
  r: Run,
  audit: Audit,
  end: End,
  replayed: string | null,
) {
  const { digest: history, ...window } = audit.history;
  const object = yield* r.store.put(bytes(["history/1", window]));
  if (object !== history) return yield* problem("Changed audit window");
  const inputs = {
    verifier: r.verifier,
    history,
    snapshot: r.project.head.snapshot.id,
    policy: r.project.head.policy.digest,
  };
  const assess = assessor(r, end, replayed);
  const { objects, digest, receipt } = yield* storeMaintenance(
    r.store,
    audit.plan,
    inputs,
    assess,
    fallback(end, r.coordinator.authorized),
  );
  if (replayed && r.previous?.report.maintenance?.receipt !== digest)
    return yield* problem("Assessment replay mismatch");
  const gaps = yield* gapsFor(audit, receipt, r, end);
  const trend = yield* compare(r, receipt).pipe(
    Effect.catch(() => Effect.succeed(unavailable("unavailable-receipt"))),
  );
  const report: MaintenanceReport = {
    ...audit.summary,
    receipt: digest,
    score: receipt.score,
    gaps,
    ...trend,
    results: receipt.results.map((result) => projectResult(result, !!replayed)),
  };
  objects.push(object);
  return { report, objects };
});
export type Assessment = Effect.Success<ReturnType<typeof assessAudit>>;
