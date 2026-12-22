import { overlaps } from "../evidence/curation.ts";
import { Effect } from "effect";
import {
  automation,
  governed,
  health,
  source,
  type Automation,
  type Project,
  type View,
} from "../../contracts/index.ts";
import type { FileFacts, OperationProfile, TypeScriptFacts } from "../../graph/index.ts";
import type { Candidate } from "./campaigns.ts";
import { complex, failureOwners, at, start, signal, operationName } from "./hotspots.ts";
import type { Subject } from "./rubric-evidence.ts";
import { runtimeCycles } from "./cochange.ts";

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

function controls(inventory: Inventory, ops: readonly OperationProfile[]) {
  for (const op of ops) {
    if (op.generatorBody || op.direct.parent !== null) continue;
    const locations = [at(op.location), ...op.privateHelpers.map(at)];
    const name = operationName(op);
    const sites = op.lifecycle.map((s) => s.kind);
    if (sites.length) inventory.control("lifecycle-owner", name, locations, sites);
    if (op.inclusiveBranches) inventory.control("decision-owner", name, locations);
  }
}
const operations = Effect.fnUntraced(function* (
  inventory: Inventory,
  project: Project,
  path: string,
) {
  const { head, base } = project;
  const current = yield* head.graph.lifecycle(path);
  inventory.operations.push(...current.value);
  if (base.snapshot.file(path) && head.snapshot.file(path)?.hash !== base.snapshot.file(path)?.hash)
    inventory.previous.push(...(yield* base.graph.lifecycle(path)).value);
  controls(inventory, current.value);
  const facts = (yield* head.graph.typescriptFacts(path)).value;
  inventory.dispatches.push(...(facts?.failureDispatches ?? []));
});

function tests(inventory: Inventory, data: Automation) {
  const overlap = overlaps(data);
  for (const path of data.active) {
    const sites = overlap.get(path) ?? [];
    const related = (data.imports.get(path) ?? []).map(start);
    const locations = [start(path), ...related.slice(0, 3), ...sites.slice(0, 4).map(at)];
    inventory.control("durable-test", path, locations);
    inventory.control("test-resilience", path, locations);
    if (!sites.length) continue;
    inventory.flag({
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

function automationWork(inventory: Inventory, data: Automation) {
  for (const path of data.candidates) {
    const live = data.live.reached.has(path);
    const checked = data.checked.reached.has(path);
    const locations = [start(path)];
    const facts = [
      live ? "Reached from an entry point" : "No known entry point",
      checked ? "Reached by verification" : "No known verification path",
    ];
    inventory.control("automation-purpose", path, locations, facts);
    if (
      live ||
      data.graph.gaps.length ||
      [...data.live.unresolved.keys()].some((p) => path.startsWith(p))
    )
      continue;
    inventory.flag({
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

const policyWork = Effect.fnUntraced(function* (inventory: Inventory, view: View) {
  const { pressure } = yield* health(view);
  const contracts = view.policy.contracts;
  const byId = new Map(contracts.map((c) => [c.id, c.path]));
  for (const c of contracts) {
    const matches = governed(c);
    const file = inventory.files.find(
      (f) => f.role?.role === "production" && f.complexity.length > 0 && matches(f.path),
    );
    if (file) inventory.control("policy-relevance", c.id, [start(c.path), start(file.path)]);
  }
  if (!pressure) return;
  for (const gap of pressure.gaps) inventory.gaps.add(gap);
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
    inventory.flag({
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

const capability = Effect.fnUntraced(function* (
  inventory: Inventory,
  head: View,
  value: FileFacts,
) {
  if (!value.symbols.some((s) => s.exported && !s.erased)) return;
  const path = value.path;
  const consumers = (yield* head.graph.reverse(path)).value;
  if (consumers.length)
    inventory.control("capability-boundary", path, [
      start(path),
      ...consumers.slice(0, 3).map(start),
    ]);
});

const scanFiles = Effect.fnUntraced(function* (project: Project) {
  const { head } = project;
  const inventory = new Inventory();
  for (const path of head.snapshot.glob("**/*")) {
    if (!source.test(path)) continue;
    const { value } = yield* head.graph.linked(path);
    if (!value || value.role?.role === "generated") continue;
    inventory.files.push(value);
    if (value.role?.role !== "production") continue;
    yield* capability(inventory, head, value);
    if (value.language === "typescript") yield* operations(inventory, project, path);
  }
  return inventory;
});

export const collectInventory = Effect.fnUntraced(function* (project: Project) {
  const { head } = project;
  const inventory = yield* scanFiles(project);
  inventory.candidates.push(...complex(inventory.operations, inventory.previous));
  inventory.candidates.push(...failureOwners(inventory.operations, inventory.dispatches));
  const packages = yield* head.graph.packages(".");
  for (const gap of packages.gaps) inventory.gaps.add(gap);
  const docs = head.policy.contracts;
  const builds = new Set(docs.flatMap((c) => c.entries?.build ?? []));
  const entries = new Set(docs.flatMap((c) => c.entries?.external ?? []));
  const cycles = runtimeCycles(inventory.files, packages.value, builds, entries);
  const data = yield* automation(head);
  tests(inventory, data);
  automationWork(inventory, data);
  yield* policyWork(inventory, head);
  const cohesion = yield* head.graph.cohesion(".");
  for (const gap of [...cohesion.gaps, ...data.graph.gaps, ...data.testGaps])
    inventory.gaps.add(gap);
  return { inventory, packages: packages.value, cycles, cohesion: cohesion.value };
});

export type Candidates = Effect.Success<ReturnType<typeof collectInventory>>;
