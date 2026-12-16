import { Effect } from "effect";
import {
  automation,
  governed,
  health,
  source,
  type Automation,
  type Project,
  type View,
} from "../contracts/index.ts";
import type { FileFacts, OperationProfile, Span } from "../graph/index.ts";
import type { ChangeWindow } from "../snapshot/index.ts";
import { campaigns, type Candidate } from "./campaigns.ts";
import { cochange } from "./cochange.ts";
import { hotspots } from "./hotspots.ts";
import type { Subject } from "./rubric-evidence.ts";

function at({ path, line, column }: Span) {
  return { path, line, column, endLine: line, endColumn: column };
}
function start(path: string) {
  return at({ path, line: 1, column: 1 });
}
function signal(metric: string, value: number) {
  return { metric, value, denominator: null };
}

class Inventory {
  readonly candidates: Candidate[] = [];
  readonly subjects: Subject[] = [];
  readonly files: FileFacts[] = [];
  readonly operations: OperationProfile[] = [];
  readonly previous: OperationProfile[] = [];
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
    this.candidates.push({
      ...item,
      owner: item.subject,
      cause: item.kind,
      exposure: 0,
      persistence: 0,
    });
  }
}

function operationName(op: OperationProfile) {
  return op.location.path + "#" + op.owner;
}
function complex(inventory: Inventory) {
  for (const { operation: op, reasons, helpers } of hotspots(
    inventory.operations,
    inventory.previous,
  )) {
    const lifecycle = op.lifecycle.length > 0;
    inventory.flag({
      kind: lifecycle ? "lifecycle" : "failure-ownership",
      subject: operationName(op),
      locations: [at(op.location), ...helpers.map((h) => at(h.location))],
      signals: [
        signal("branches", op.inclusiveBranches),
        signal("decision depth", op.maxDecisionDepth),
        signal("conditional steps", op.conditionalSteps),
        signal("shared mutable bindings", op.sharedMutableBindings),
      ],
      invariant: lifecycle
        ? "Keep cleanup reliable on every exit."
        : "Preserve the result of each decision.",
      recommendation: lifecycle
        ? "Keep acquisition and cleanup in the same operation."
        : "Separate independent decisions and give each transition one owner.",
      completion: lifecycle
        ? "Success, failure and interruption release the same resources."
        : "Changing a decision requires editing only its owner.",
      counterevidence: ["A single explicit state machine may need many branches."],
      families: reasons,
      consequence: false,
      severity: op.maxDecisionDepth + op.conditionalSteps,
    });
  }
}

function controls(i: Inventory, ops: readonly OperationProfile[]) {
  for (const op of ops) {
    if (op.generatorBody || op.direct.parent !== null) continue;
    const locations = [at(op.location), ...op.privateHelpers.map(at)];
    if (op.lifecycle.length)
      i.control(
        "lifecycle-owner",
        operationName(op),
        locations,
        op.lifecycle.map((s) => s.kind),
      );
    if (op.inclusiveBranches) i.control("decision-owner", operationName(op), locations);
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
  for (const dispatch of facts?.failureDispatches ?? []) {
    i.flag({
      kind: "failure-ownership",
      subject: path + "#" + dispatch.identity,
      locations: [at(dispatch), ...dispatch.provenance.map(at)],
      signals: [signal("failure flow sites", dispatch.provenance.length)],
      invariant: "Keep failure handling stable across message changes.",
      recommendation: "Dispatch on a typed failure or stable identifier.",
      completion: "Changing failure prose cannot change the selected behavior.",
      counterevidence: ["A message can be part of an external protocol."],
      families: ["failure provenance", "dispatch"],
      consequence: true,
      severity: dispatch.provenance.length,
    });
  }
});

function assertionSites(data: Automation) {
  const owners = new Map<string, Span[]>();
  for (const [path, tests] of data.tests) {
    if (!data.active.has(path)) continue;
    for (const test of tests) {
      if (test.suite || test.control) continue;
      for (const assertion of test.assertions)
        owners.getOrInsertComputed(assertion.identity, () => []).push(assertion.at);
    }
  }
  return owners.values();
}
function overlaps(data: Automation) {
  const overlap = new Map<string, Span[]>();
  for (const sites of assertionSites(data)) {
    if (sites.length < 2) continue;
    for (const [index, site] of sites.entries()) {
      const peer = sites[index === 0 ? 1 : 0];
      if (peer) overlap.getOrInsertComputed(site.path, () => []).push(site, peer);
    }
  }
  return overlap;
}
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

export const opportunities = Effect.fn("tenet.check.opportunities")(function* (
  project: Project,
  history: ChangeWindow,
) {
  const i = yield* inventory(project);
  const { head } = project;
  complex(i);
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
  const ranked = campaigns(cohesion.value, changes, i.candidates);
  const gaps = [
    ...new Set([...i.gaps, ...cohesion.gaps, ...data.graph.gaps, ...data.testGaps]),
  ].slice(0, 10);
  return { ...ranked, subjects: i.subjects, gaps };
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
