import { overlaps } from "./curation.ts";
import { Effect, Schema as S } from "effect";
import { automation, governed, health, source } from "../contracts/index.ts";
import type { Automation, Project, View } from "../contracts/index.ts";
import {
  type PackageNode,
  packageOwner,
  type FileFacts,
  type OperationProfile,
  type TypeScriptFacts,
} from "../graph/index.ts";
import type { ChangeWindow } from "../snapshot/index.ts";
import { Campaign, campaigns, type Candidate } from "./campaigns.ts";
import { CriterionId } from "./assessment.ts";
import { Location } from "../tools/index.ts";
import { cochange, runtimeCycles } from "./cochange.ts";
import { at, start, signal, complex, failureOwners, operationName } from "./hotspots.ts";
import type { Subject } from "./rubric-evidence.ts";

class Inventory {
  readonly candidates: Candidate[] = [];
  readonly subjects: Subject[] = [];
  readonly files: FileFacts[] = [];
  readonly operations: OperationProfile[] = [];
  readonly previous: OperationProfile[] = [];
  readonly dispatches: TypeScriptFacts["failureDispatches"][number][] = [];
  readonly gaps = new Set<string>();

  control(
    criterion: Subject["criterion"],
    subject: string,
    locations: Subject["locations"],
    facts: string[] = [],
  ) {
    this.subjects.push({ criterion, subject, locations, facts, counterevidence: [] });
  }

  flag(item: Omit<Candidate, "owner" | "cause" | "exposure" | "persistence">) {
    const owner = item.subject,
      cause = item.kind;
    this.candidates.push({ ...item, owner, cause, exposure: 0, persistence: 0 });
  }
}

function controls(i: Inventory, ops: readonly OperationProfile[]) {
  for (const op of ops) {
    if (op.generatorBody || op.direct.parent !== null) continue;
    const locations = [at(op.location), ...op.privateHelpers.map(at)];
    const name = operationName(op);
    const sites = op.lifecycle.map((s) => s.kind);
    if (sites.length) i.control("lifecycle-owner", name, locations, sites);
    if (op.inclusiveBranches) i.control("decision-owner", name, locations);
  }
}
const operations = Effect.fnUntraced(function* (i: Inventory, project: Project, path: string) {
  const { head, base } = project;
  const current = yield* head.graph.lifecycle(path);
  i.operations.push(...current.value);
  if (base.snapshot.file(path) && head.snapshot.file(path)?.hash !== base.snapshot.file(path)?.hash)
    i.previous.push(...(yield* base.graph.lifecycle(path)).value);
  controls(i, current.value);
  const facts = (yield* head.graph.typescriptFacts(path)).value;
  i.dispatches.push(...(facts?.failureDispatches ?? []));
});

function tests(i: Inventory, data: Automation) {
  const overlap = overlaps(data);
  for (const path of data.active) {
    const sites = overlap.get(path) ?? [];
    const related = (data.imports.get(path) ?? []).map(start);
    const locations = [start(path), ...related.slice(0, 3), ...sites.slice(0, 4).map(at)];
    i.control("durable-test", path, locations);
    i.control("test-resilience", path, locations);
    if (!sites.length) continue;
    i.flag({
      kind: "test-curation",
      subject: path,
      locations,
      signals: [signal("repeated assertions", sites.length / 2)],
      invariant: "Keep a witness for each consequential failure.",
      recommendation: "Compare overlapping assertions and consolidate equivalent coverage.",
      completion: "Each retained assertion catches a distinct failure.",
      counterevidence: ["The same assertion can check different triggers or recovery paths."],
      families: ["assertion overlap"],
      consequence: false,
      severity: sites.length,
    });
  }
}

function automationWork(i: Inventory, data: Automation) {
  for (const path of data.candidates) {
    const live = data.live.reached.has(path);
    const checked = data.checked.reached.has(path);
    const locations = [start(path)];
    const facts = [
      live ? "Reached from an entry point" : "No known entry point",
      checked ? "Reached by verification" : "No known verification path",
    ];
    i.control("automation-purpose", path, locations, facts);
    if (
      live ||
      data.graph.gaps.length ||
      [...data.live.unresolved.keys()].some((p) => path.startsWith(p))
    )
      continue;
    i.flag({
      kind: "automation",
      subject: path,
      locations,
      signals: [signal("known entry points", 0)],
      invariant: "Keep operational commands discoverable.",
      recommendation: "Connect the script to a maintained command or retire it.",
      completion: "A documented or automated entry point reaches every retained script.",
      counterevidence: ["An external scheduler may call this script."],
      families: ["reachability"],
      consequence: false,
      severity: 1,
    });
  }
}

const policyWork = Effect.fnUntraced(function* (i: Inventory, view: View) {
  const { pressure } = yield* health(view);
  const contracts = view.policy.contracts;
  const byId = new Map(contracts.map((c) => [c.id, c.path]));
  for (const c of contracts) {
    const matches = governed(c);
    const file = i.files.find(
      (f) => f.role?.role === "production" && f.complexity.length > 0 && matches(f.path),
    );
    if (file) i.control("policy-relevance", c.id, [start(c.path), start(file.path)]);
  }
  if (!pressure) return;
  for (const gap of pressure.gaps) i.gaps.add(gap);
  const groups = pressure.identicalScopes.map((s) => ({
    ids: s.contracts,
    metric: "contracts with equivalent scope",
    count: s.contracts.length,
  }));
  for (const issue of pressure.bindings)
    groups.push({ ids: [issue.contract], metric: issue.reason + " checker bindings", count: 1 });
  for (const { ids, metric, count } of groups) {
    const subject = ids[0];
    if (!subject) continue;
    const locations = ids.flatMap((id) => byId.get(id) ?? []).map(start);
    i.flag({
      kind: "policy",
      subject,
      locations,
      signals: [signal(metric, count)],
      invariant: "Preserve every applicable guarantee.",
      recommendation: "Check each binding and narrow governance to the files it constrains.",
      completion: "Each governed file has a relevant obligation and each named checker resolves.",
      counterevidence: ["Distinct guarantees can legitimately govern the same files."],
      families: ["policy scope"],
      consequence: false,
      severity: count,
    });
  }
});

const Profile = S.Struct({ role: S.String, owner: S.String, size: S.Natural });
const AuditSubject = S.Struct({
  criterion: CriterionId,
  subject: S.NonEmptyString,
  facts: S.Array(S.String),
  counterevidence: S.Array(S.String),
  locations: S.Array(Location),
  profile: S.optionalKey(Profile),
});
const Ranking = S.Struct({
  candidateCount: S.Natural,
  ranked: S.Array(Campaign),
  top: S.Array(Campaign).check(S.isMaxLength(5)),
  subjects: S.Array(AuditSubject),
  gaps: S.Array(S.String).check(S.isMaxLength(10)),
}).check(S.makeFilter((r) => r.candidateCount === r.ranked.length));

export const opportunities = Effect.fn("tenet.check.opportunities")(function* (
  project: Project,
  history: ChangeWindow,
) {
  const compute = rank(project, history);
  if (!project.analysis || history.partial) return yield* compute;
  const result = yield* project.analysis(["opportunities", history.digest], Ranking, compute);
  return { ...result, gaps: [...result.gaps] };
});

const rank = Effect.fnUntraced(function* (project: Project, history: ChangeWindow) {
  const i = yield* inventory(project);
  const { head } = project;
  i.candidates.push(...complex(i.operations, i.previous));
  i.candidates.push(...failureOwners(i.operations, i.dispatches));
  const packages = yield* head.graph.packages(".");
  for (const gap of packages.gaps) i.gaps.add(gap);
  const docs = head.policy.contracts;
  const builds = new Set(docs.flatMap((c) => c.entries?.build ?? []));
  const entries = new Set(docs.flatMap((c) => c.entries?.external ?? []));
  const cycles = runtimeCycles(i.files, packages.value, builds, entries);
  const data = yield* automation(head);
  tests(i, data);
  automationWork(i, data);
  yield* policyWork(i, head);
  const cohesion = yield* head.graph.cohesion(".");
  const changes = cochange(history, i.files);
  for (const risk of changes.risks)
    if (risk.exports && risk.fanIn + risk.fanOut >= 2)
      i.control(
        "extension-locality",
        risk.path,
        [start(risk.path)],
        ["Source commits touching this path: " + risk.touches],
      );
  for (const cycle of cycles) i.candidates.push(runtimeCampaign(cycle, changes));
  const ranked = campaigns(cohesion.value, changes, i.candidates);
  const gaps = [
    ...new Set([...i.gaps, ...cohesion.gaps, ...data.graph.gaps, ...data.testGaps]),
  ].slice(0, 10);
  const subjects = profilesFor(i, packages.value);
  return { ...ranked, subjects, gaps };
});

const capability = Effect.fnUntraced(function* (i: Inventory, head: View, value: FileFacts) {
  if (!value.symbols.some((s) => s.exported && !s.erased)) return;
  const path = value.path;
  const consumers = (yield* head.graph.reverse(path)).value;
  if (consumers.length)
    i.control("capability-boundary", path, [start(path), ...consumers.slice(0, 3).map(start)]);
});

const inventory = Effect.fnUntraced(function* (project: Project) {
  const { head } = project;
  const i = new Inventory();
  for (const path of head.snapshot.glob("**/*")) {
    if (!source.test(path)) continue;
    const { value } = yield* head.graph.linked(path);
    if (!value || value.role?.role === "generated") continue;
    i.files.push(value);
    if (value.role?.role !== "production") continue;
    yield* capability(i, head, value);
    if (value.language === "typescript") yield* operations(i, project, path);
  }
  return i;
});

function runtimeCampaign(
  cycle: ReturnType<typeof runtimeCycles>[number],
  history: ReturnType<typeof cochange>,
): Candidate {
  const { members, edges, cut, consumers } = cycle;
  const subject = members.join(" ↔ ");
  const paths = new Set(edges.flatMap((e) => [e.location.path, e.target]));
  const touches = history.risks.filter((r) => paths.has(r.path)).reduce((n, r) => n + r.touches, 0);
  return {
    kind: "runtime-cycle",
    owner: JSON.stringify(members),
    cause: "runtime-cycle",
    subject,
    cycle,
    locations: [
      ...edges.map((e) => e.location),
      ...cycle.entryPoints.map(start),
      ...consumers.map(start),
    ],
    signals: [
      signal("folders", members.length),
      signal("runtime imports", edges.length),
      signal("external consumers", consumers.length),
      signal("recent touches", touches),
    ],
    invariant: "Sibling folders must admit a runtime dependency order.",
    recommendation: `Start with ${cut.location.path} → ${cut.target}. Move shared decisions into a leaf or lift orchestration above the folders.`,
    counterevidence: [
      "These folders may own a single invariant. Check whether they should share one boundary.",
    ],
    completion:
      "Dissolve the entire component without introducing another runtime cycle. Verify affected consumers and failure paths.",
    families: ["runtime", "dependency direction"],
    consequence: true,
    exposure: consumers.length,
    persistence: touches,
    severity: edges.length,
  };
}

function profilesFor(i: Inventory, packages: readonly PackageNode[]) {
  const profiles = new Map<string, typeof Profile.Type>();
  for (const { path, lines, role } of i.files) {
    const owner = packageOwner(packages, path)?.root ?? ".";
    profiles.set(path, { role: role?.role ?? "unknown", size: lines, owner });
  }
  return i.subjects.map((s) => {
    const profile = profiles.get(s.locations[0]?.path ?? "");
    return profile ? { ...s, profile } : s;
  });
}
