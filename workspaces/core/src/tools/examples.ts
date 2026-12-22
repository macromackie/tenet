import { posix } from "node:path";
import { Effect, Schema, Option } from "effect";
import { Tool } from "../contracts/index.ts";
import { reusable, type ProbeReceipt, type Outcome, type Diagnostic } from "./receipt.ts";
import { containment } from "./hazards.ts";
import { missingEntry } from "./example-facts.ts";
import type { ExampleScope } from "./example-scope.ts";
import type { ProbeRequirements } from "./requirements.ts";
import { groupSites } from "./universal/examples.ts";
import { checks } from "./catalog.ts";

export type { Use, RequiredSubjects as Requirements } from "./requirements.ts";

const graphRules = new Set([
  "universal@1#acyclic-components",
  "universal@1#module-dag",
  containment,
  "universal@2#folder-dag",
  "universal@2#public-entries",
  "universal@2#hazard-discovery",
  "universal@2#zero-junk",
]);

type Gap = { scope: ExampleScope; rule: string; gap: string };
function unrelatedGap({ scope, rule, gap }: Gap) {
  if (checks.has(rule) && gap.startsWith("Base: ")) return true;
  if (!graphRules.has(rule)) return false;
  if (rule === "universal@2#zero-junk") {
    const owner = missingEntry(gap);
    if (owner) return !scope.locations.has(owner);
    if (
      scope.javascriptOnly &&
      /^Unsupported zero-junk coverage (?:outside JS\/TS: |for Go$)/u.test(gap)
    )
      return true;
  }
  const origin = scope.evidence.attributed.get(gap);
  return origin !== undefined && !scope.files.has(origin);
}

type Finding = { scope: ExampleScope; diagnostic: Diagnostic; adapter: string };
function boundary({ scope, diagnostic, path }: Finding & { path: string }) {
  if (scope.files.has(path) || scope.locations.has(path)) return true;
  if (diagnostic.code === "universal@2#folder-dag") {
    const group = scope.evidence.folders.get(diagnostic.anchor);
    return group !== undefined && !group.isDisjointFrom(scope.locations);
  }
  if (diagnostic.observed.startsWith("Unowned directory "))
    return scope.locations.has(
      diagnostic.observed.slice("Unowned directory ".length).replace(/\/$/u, ""),
    );
  if (diagnostic.observed.startsWith("Unknown module "))
    return scope.locations.has(diagnostic.observed.slice("Unknown module ".length));
  if (diagnostic.observed.startsWith("Missing public entry point"))
    return scope.locations.has(posix.dirname(path));
  if (diagnostic.observed.startsWith("Module cycle "))
    return diagnostic.observed
      .slice("Module cycle ".length)
      .split(" → ")
      .some((name) => scope.modules.has(name));
  return false;
}
const native = Schema.is(Tool);
function relevant(finding: Finding) {
  const { scope, adapter, diagnostic } = finding;
  if (!diagnostic.location) return true;
  const { path } = diagnostic.location;
  if (adapter === "universal@2#hazard-discovery" && scope.deferred(diagnostic.location))
    return false;
  if (graphRules.has(adapter) || adapter === "universal@1#no-orphan-helpers")
    return boundary({ ...finding, path });
  return fileRelevant({ adapter, path, scope });
}
type FileCheck = { adapter: string; path: string; scope: ExampleScope };
function fileRelevant({ adapter, path, scope }: FileCheck) {
  if (adapter === "oxfmt" || adapter === "oxlint") return path === scope.path;
  if (native(adapter)) return path === scope.path || !/\.(?:[cm]?[jt]sx?|pyi?|rs)$/u.test(path);
  return true;
}

function describe({ location, observed }: Diagnostic) {
  if (!location) return observed;
  return `${location.path}:${location.line}:${location.column} · ${observed}`;
}

const exportAnchor = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Tuple([Schema.String, Schema.Literal("export"), Schema.String])),
);
function descriptions(diagnostics: readonly Diagnostic[]) {
  const groups = new Map<string, Map<string, string>>();
  const messages = new Set<string>();
  for (const diagnostic of diagnostics) {
    const message = describe(diagnostic);
    messages.add(message);
    const { code, anchor, location } = diagnostic;
    if (code !== "universal@2#zero-junk" || !location) continue;
    const entry = Option.getOrUndefined(exportAnchor(anchor));
    if (!entry) continue;
    const group = groups.getOrInsertComputed(entry[0], () => new Map());
    group.set(message, `${entry[2]} at ${location.line}:${location.column}`);
  }
  for (const [path, sites] of groups) {
    if (sites.size < 2) continue;
    for (const message of sites.keys()) messages.delete(message);
    messages.add(path + " · Unconsumed exports " + [...sites.values()].join(", "));
  }
  return [...messages];
}

type Coverage = {
  receipt: ProbeReceipt;
  expected: ReadonlySet<string>;
  scope: ExampleScope | undefined;
};
function violations({ receipt, expected, scope }: Coverage) {
  const { adapter, diagnostics, inheritedDiagnostics = [] } = receipt;
  const failures: Diagnostic[] = [];
  for (const diagnostic of [...diagnostics, ...inheritedDiagnostics]) {
    if (!expected.has(diagnostic.subject) || (scope && !relevant({ scope, adapter, diagnostic })))
      continue;
    failures.push(diagnostic);
  }
  return descriptions(failures).map((reason) => adapter + " · " + reason);
}

function coverageGaps({ scope, receipt, expected }: Coverage) {
  const { adapter, gaps } = receipt;
  if (!gaps.length) {
    const covered = new Set(receipt.covered);
    return [...expected]
      .filter((id) => !covered.has(id))
      .map((id) => "Missing " + adapter + " coverage for " + id);
  }
  if (!scope) return [...gaps];
  // The receipt combines gaps across the batch. The original HEAD inspections
  // retain each subject's gaps and any failures suppressed by the comparison.
  const local = scope.evidence.local.get(adapter);
  if (local) {
    const problems: string[] = [];
    for (const id of expected) {
      const check = local.get(id);
      if (!check) problems.push("Missing " + adapter + " coverage for " + id);
      else problems.push(...check.gaps, ...check.failures.map(describe));
    }
    return problems;
  }
  return graphGaps({ scope, receipt });
}

function graphGaps({ scope, receipt }: { scope: ExampleScope; receipt: ProbeReceipt }) {
  const { adapter, gaps } = receipt;
  const problems = gaps.filter((gap) => !unrelatedGap({ scope, rule: adapter, gap }));
  const proof = scope.evidence.proofs.get(adapter);
  if (!proof) return problems;
  const applies = (diagnostic: Diagnostic) => relevant({ scope, adapter, diagnostic });
  problems.push(...descriptions(proof.failures.filter(applies)));
  const resolved = scope.evidence.resolution();
  if (adapter === "universal@2#zero-junk" && resolved && !problems.length) {
    problems.push(
      ...[...resolved.gaps].filter((gap) => !unrelatedGap({ scope, rule: adapter, gap })),
    );
    problems.push(...descriptions(resolved.failures.filter(applies)));
  }
  return problems;
}

type Prerequisites = {
  requirements: ProbeRequirements;
  receipts: readonly ProbeReceipt[];
};

export const prepareEvidence = Effect.fnUntraced(function* ({
  requirements,
  receipts,
}: Prerequisites) {
  const evidence = requirements.example?.scope.evidence;
  if (!evidence) return;
  for (const receipt of receipts) {
    if (receipt.gaps.length || receipt.diagnostics.length || receipt.inheritedDiagnostics?.length)
      yield* evidence.prepareEvidence(receipt);
  }
});

type Verification = { requirements: ProbeRequirements; receipt: ProbeReceipt; seen: Set<string> };
function blockers({ requirements, receipt, seen }: Verification) {
  const { adapter } = receipt;
  const { example } = requirements;
  const expected = requirements.subjects.get(receipt.key);
  if (!expected) return ["Unknown prerequisite " + adapter];
  const coverage = { receipt, expected, scope: example?.scope };
  const reasons = violations(coverage);
  for (const gap of coverageGaps(coverage)) {
    if (adapter === containment && example?.hazardTests.has(gap)) continue;
    if (seen.has(gap)) continue;
    seen.add(gap);
    reasons.push(adapter + " · " + gap);
  }
  return reasons;
}

type Result = Prerequisites & { outcome: Outcome };
function exampleGaps({ outcome, requirements, receipts }: Result) {
  const gaps = new Set(outcome.gaps);
  const { example } = requirements;
  if (!example) return gaps;
  for (const gap of example.scope.gaps) gaps.add(gap);
  for (const rule of example.missingRules)
    gaps.add("Missing " + rule + " coverage for " + example.scope.path);
  const seen = new Set(gaps);
  for (const receipt of receipts) {
    for (const reason of blockers({ requirements, receipt, seen })) gaps.add(reason);
  }
  const sites = new Set(outcome.macroSites?.map((site) => site.reason));
  for (const receipt of receipts)
    if (graphRules.has(receipt.adapter)) groupSites(receipt, gaps, sites);
  return gaps;
}

export function verifyPrerequisites(result: Result): Outcome {
  const { outcome, requirements, receipts } = result;
  let gaps: Set<string>;
  if (requirements.example) {
    gaps = exampleGaps(result);
    if (!gaps.size) return outcome;
  } else {
    if (!receipts.length) return outcome;
    const failed = receipts.filter(
      (receipt) => blockers({ requirements, receipt, seen: new Set() }).length,
    );
    if (!failed.length) return outcome;
    gaps = new Set(outcome.gaps);
    for (const receipt of failed)
      gaps.add("Unverified prerequisite " + receipt.adapter + " " + receipt.key);
  }
  return { ...outcome, covered: [], gaps: [...gaps], disposition: prerequisiteStatus(result) };
}

function prerequisiteStatus({ requirements, receipts, outcome }: Result) {
  const { example } = requirements;
  if (
    receipts.some((receipt) => !reusable(receipt)) ||
    example?.missingRules.size ||
    example?.scope.unavailable
  )
    return "missing-prerequisite";
  if (outcome.gaps.length) return outcome.disposition ?? "invalid";
  return "deterministic-limitation";
}
