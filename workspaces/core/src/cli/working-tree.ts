import { Effect } from "effect";
import { posix } from "node:path";
import { parse, type Archive } from "../check/index.ts";
import { type ChecklistPlan, ArchivedPlan, openProject, type View } from "../contracts/index.ts";
import { standards } from "../tools/index.ts";
import { history } from "./repository.ts";
export const workingTree = Effect.fn("tenet.cli.workingTree")(function* (root: string) {
  const project = yield* openProject({ root, base: null }, standards);
  const store = yield* history(root);
  const latest = store ? yield* store.latest() : null;
  const { head } = project;
  const archive = latest && store ? yield* store.read(latest) : null;
  const r = archive?.report;
  const fresh = current(project, r);
  const examples = fresh && archive ? yield* verifiedExamples(archive, head) : [];
  return { head, latest, fresh, examples };
});

const canonical = "universal@1#canonical-examples";

function passed(item?: { complete: boolean; state: string }) {
  return item?.complete && ["pass", "unchanged"].includes(item.state);
}

const verifiedExamples = Effect.fnUntraced(function* (archive: Archive, head: View) {
  const { report } = archive;
  const row = report.rows.find((r) => r.id === canonical);
  if (!passed(row)) return [];
  const claim = report.claims.find((c) => c.row === canonical && c.cell === "head/head");
  if (!claim || !passed(claim)) return [];
  const plan = yield* parse(ArchivedPlan, yield* archive.get(archive.seal.plan));
  const rule = plan.claims.find((c) => c.id === claim.id);
  if (plan.id !== report.plan || rule?.subjects !== claim.subjects || rule.disposition !== "review")
    return [];
  return verifiedPaths(head, plan, claim);
});

function verifiedPaths(
  head: View,
  plan: ChecklistPlan,
  claim: Archive["report"]["claims"][number],
) {
  const members = plan.sets.find((s) => s.id === claim.subjects)?.members ?? [];
  const covered = new Set(
    plan.sets
      .filter((s) => claim.covered.includes(s.id))
      .flatMap((s) => s.members.map((member) => member.id)),
  );
  const nominations = new Map(
    head.policy.contracts.map((c) => [c.id, c.example && posix.join(c.root, c.example)]),
  );
  const verified: string[] = [];
  for (const member of members) {
    if (member.role !== "example" || !covered.has(member.id)) continue;
    const path = nominations.get(member.id);
    if (path && member.path === path && member.target === path) verified.push(path);
  }
  return verified;
}

function current(
  project: import("../contracts/index.ts").Project,
  r?: import("../check/index.ts").CheckReport,
) {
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
