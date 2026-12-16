import { Effect } from "effect";
import { posix } from "node:path";
import {
  parse,
  verifyReceipt,
  type Archive,
  type Claim,
  type CheckReport,
} from "../check/index.ts";
import {
  type ChecklistPlan,
  ArchivedPlan,
  openProject,
  governed,
  type View,
  exampleRule,
  exampleClaimId,
  type ExampleEvidence,
} from "../contracts/index.ts";
import { standards } from "../tools/index.ts";
import { history } from "./repository.ts";
export const workingTree = Effect.fn("tenet.cli.workingTree")(function* (
  root: string,
  path: string | null,
) {
  const project = yield* openProject({ root, base: null }, standards);
  const store = yield* history(root);
  const latest = store ? yield* store.latest() : null;
  const { head } = project;
  const archive = latest && store ? yield* store.read(latest) : null;
  const fresh = current(project, archive?.report);
  const evidence = path ? yield* nominations(head, archive, fresh, path) : [];
  return { project, head, latest, fresh, evidence };
});

const archivedPlan = Effect.fnUntraced(function* (archive: Archive) {
  const plan = yield* parse(ArchivedPlan, yield* archive.get(archive.seal.plan));
  return plan.id === archive.report.plan ? plan : null;
});

const nominations = Effect.fnUntraced(function* (
  head: View,
  archive: Archive | null,
  fresh: boolean,
  target: string,
) {
  const results: ExampleEvidence[] = [];
  const currentPlan = fresh && archive ? yield* archivedPlan(archive) : null;
  for (const contract of head.policy.contracts) {
    if (!contract.example || !governed(contract)(target)) continue;
    const path = posix.join(contract.root, contract.example);
    const nomination = { contract: contract.id, path };
    if (!archive || !currentPlan) {
      const message = archive ? "The latest check is stale" : "No check recorded";
      results.push({ ...nomination, reasons: [message] });
      continue;
    }
    const reasons = yield* review(archive, currentPlan, contract.id, path);
    results.push({ ...nomination, reasons });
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
  if (!row) return ["Canonical example verification was not enabled"];
  const claim = report.claims.find((c) => c.id === id);
  const rule = plan.claims.find((c) => c.id === id);
  if (!claim || !rule || !row.claims.includes(id))
    return ["The latest check did not cover this nomination"];
  const reasons = blockers(report, claim);
  if (reasons.length) return reasons;
  if (rule.disposition !== "review") return [rule.reason ?? "Nomination was not checked"];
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

function current(project: import("../contracts/index.ts").Project, r?: CheckReport) {
  const { seed, head } = project;
  return (
    !!r &&
    !r.stale &&
    r.head === head.snapshot.id &&
    r.headSha === project.revision.headSha &&
    r.seed === (seed?.snapshot.id ?? null) &&
    r.policy.head === head.policy.digest
  );
}
