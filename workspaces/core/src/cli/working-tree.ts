import { Effect, Struct } from "effect";
import { posix } from "node:path";
import {
  parse,
  MaintenanceReceipt,
  type StatusReport,
  verifyReceipt,
  type Archive,
  type Claim,
  type CheckReport,
} from "../check/index.ts";
import {
  type ChecklistPlan,
  ArchivedPlan,
  type Project,
  type View,
  exampleRule,
  exampleClaimId,
  type ExampleEvidence,
} from "../contracts/index.ts";
import type { publishedHistory } from "../storage/index.ts";

type PublishedHistoryReader = NonNullable<Effect.Success<ReturnType<typeof publishedHistory>>>;

export const workingTree = Effect.fn("tenet.cli.workingTree")(function* (
  project: Project,
  path: string | null,
  store: PublishedHistoryReader | null,
) {
  const { head } = project;
  const observation = yield* Effect.result(inspect({ project, path, store }));
  if (observation._tag === "Failure")
    return {
      project,
      head,
      latest: null,
      fresh: false,
      evidence: [],
      latestClaims: [],
      rubric: null,
      unavailable: true,
    };
  return { project, head, ...observation.success, unavailable: false };
});

const inspect = Effect.fnUntraced(function* ({
  project,
  path,
  store,
}: {
  project: Project;
  path: string | null;
  store: PublishedHistoryReader | null;
}) {
  const archive = store ? yield* store.latest() : null;
  if (!archive) return { latest: null, fresh: false, evidence: [], rubric: null, latestClaims: [] };
  const { report } = archive;
  const fresh = current({ project, report });
  const evidence = yield* nominations({ head: project.head, archive, fresh });
  const rubric = !path && store ? yield* priorSummary(project, store, archive) : null;
  const latestClaims = fresh
    ? report.claims.map((c) => Struct.pick(c, ["id", "row", "clause", "cell", "state", "complete"]))
    : [];
  return { latest: report.run, fresh, evidence, rubric, latestClaims };
});

const archivedPlan = Effect.fnUntraced(function* (archive: Archive) {
  const plan = yield* parse(ArchivedPlan, yield* archive.get(archive.seal.plan));
  return plan.id === archive.report.plan ? plan : null;
});

const nominations = Effect.fnUntraced(function* ({
  head,
  archive,
  fresh,
}: {
  head: View;
  archive: Archive;
  fresh: boolean;
}) {
  const results: ExampleEvidence[] = [];
  const currentPlan = fresh ? yield* archivedPlan(archive) : null;
  for (const contract of head.policy.contracts) {
    if (!contract.example) continue;
    const path = posix.join(contract.root, contract.example);
    const nomination = { contract: contract.id, path };
    if (!currentPlan) {
      const id = exampleClaimId("head/head", contract.id, path);
      const prior = archive.report.claims.find((c) => c.id === id);
      if (prior && (prior.state === "fail" || blockers(archive.report, prior).length))
        results.push({
          ...nomination,
          reasons: ["The latest check is stale and reported problems with this example"],
        });
      continue;
    }
    const reasons = yield* review(archive, currentPlan, contract.id, path);
    if (!reasons) continue;
    if (reasons.length) results.push({ ...nomination, reasons });
    else results.push({ ...nomination, claim: exampleClaimId("head/head", contract.id, path) });
  }
  return results;
});

function blockers(report: CheckReport, claim: Claim) {
  const problems = report.findings
    .filter((f) => claim.findings.includes(f.id))
    .map((f) => f.observed);
  problems.push(...claim.gaps.map((g) => g.reason));
  return [...new Set(problems)];
}

function complete(claim: Claim) {
  return (
    claim.complete &&
    claim.settled &&
    !!claim.dependencies &&
    ["pass", "unchanged"].includes(claim.state) &&
    claim.covered.length === 1 &&
    claim.covered[0] === claim.subjects
  );
}

function matches(plan: ChecklistPlan, claim: Claim, contract: string, path: string) {
  const members = plan.sets.find((s) => s.id === claim.subjects)?.members;
  if (!members) return false;
  const [member] = members;
  return (
    claim.cell === "head/head" &&
    claim.row === exampleRule &&
    members.length === 1 &&
    member?.role === "example" &&
    member.id === contract &&
    member.path === path &&
    member.target === path
  );
}

const review = Effect.fnUntraced(function* (
  archive: Archive,
  plan: ChecklistPlan,
  contract: string,
  path: string,
) {
  const { report } = archive;
  const id = exampleClaimId("head/head", contract, path);
  const row = report.rows.find((r) => r.id === exampleRule && !r.removed);
  if (!row) return null;
  const claim = report.claims.find((c) => c.id === id);
  const rule = plan.claims.find((c) => c.id === id);
  if (!claim || !rule || !row.claims.includes(id))
    return ["The latest check did not cover this nomination"];
  const reasons = blockers(report, claim);
  if (reasons.length) return reasons;
  if (rule.disposition !== "review") return null;
  if (!matches(plan, claim, contract, path))
    return ["The archived nomination does not match this contract"];
  if (!complete(claim)) return ["Incomplete canonical example verification"];
  return yield* coverage(archive, claim, contract);
});

const coverage = Effect.fnUntraced(function* (archive: Archive, claim: Claim, contract: string) {
  const [target] = claim.required;
  const [object] = claim.receipts;
  if (!target || !object || claim.required.length !== 1 || claim.receipts.length !== 1)
    return ["Missing example receipt"];
  const receipt = yield* verifyReceipt(archive, target, object);
  if (
    receipt.adapter !== exampleRule ||
    receipt.result !== "pass" ||
    receipt.covered.length !== 1 ||
    receipt.covered[0] !== contract
  )
    return ["Incomplete example receipt"];
  return [];
});

function current({ project, report: r }: { project: Project; report: CheckReport }) {
  const { seed, head } = project;
  return (
    !r.stale &&
    r.head === head.snapshot.id &&
    r.headSha === project.revision.headSha &&
    r.seed === (seed?.snapshot.id ?? null) &&
    r.policy.head === head.policy.digest
  );
}

function eligible(project: Project, report: CheckReport) {
  return (
    report.scope === "all" &&
    report.end === "finished" &&
    report.maintenance &&
    current({ project, report })
  );
}

const priorSummary = Effect.fnUntraced(function* (
  project: Project,
  store: PublishedHistoryReader,
  latest: Archive,
) {
  let report: CheckReport | null = latest.report;
  const seen = new Set<string>();
  while (report && !seen.has(report.run)) {
    seen.add(report.run);
    if (eligible(project, report)) {
      const archive =
        report.run === latest.report.run
          ? latest
          : yield* store.read(report.run).pipe(Effect.orElseSucceed(() => null));
      if (!archive) break;
      const { maintenance } = archive.report;
      if (!maintenance) break;
      const receipt = yield* parse(MaintenanceReceipt, yield* archive.get(maintenance.receipt));
      if (MaintenanceReceipt.compatible(receipt)) return summarize(report.run, maintenance);
    }
    if (!report.previous || report.head !== project.head.snapshot.id) break;
    report = yield* store.peekReport(report.previous).pipe(Effect.orElseSucceed(() => null));
  }
  return null;
});
function summarize(
  run: string,
  report: NonNullable<CheckReport["maintenance"]>,
): NonNullable<StatusReport["rubric"]> {
  const { score, trendAvailability, results } = report;
  const judges = results.flatMap((r) => r.audit?.judge ?? []);
  const unavailable = results.filter(
    (r) => r.criterion !== "policy-relevance" && r.audit?.judge.state === "unavailable",
  ).length;
  const unattempted = judges.filter((t) => t.state === "unattempted").length;
  const reasons = judges.flatMap((t) => (!("value" in t) ? [t.reason] : []));
  const reason =
    reasons.find((r) => r === "authentication" || r === "authorization") ?? reasons[0] ?? null;
  return {
    run,
    score,
    trendAvailability: trendAvailability ?? { available: false, reason: "unavailable-receipt" },
    unavailable,
    unattempted,
    reason,
  };
}
