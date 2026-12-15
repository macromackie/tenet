import { posix } from "node:path";
import { Effect } from "effect";
import { ReshapeAction, reshapeClause, nominationScopes, type View } from "../contracts/index.ts";
import type { Finding } from "../evidence/index.ts";
import { readError, type GuideError } from "./errors.ts";
import { encode, Roadmap, type Advisory, type RoadmapStep } from "./validate.ts";

type Kind = RoadmapStep["kind"];
type Candidate = Omit<RoadmapStep, "order">;
type Components = readonly (readonly string[])[];

type FindingKind = ReshapeAction | "boundary";
const kinds = new Map<string, FindingKind>([
  ["universal@1#module-dag", "boundary"],
  ["python@1#package-boundaries", "boundary"],
  ["universal@1#acyclic-components", "cycle"],
  ["universal@1#file-ceiling", "ceiling"],
  ["universal@1#function-ceiling", "ceiling"],
  ["universal@1#no-orphan-helpers", "orphan"],
  ["universal@1#hazard-containment", "hazard"],
  ["universal@1#canonical-examples", "example"],
  ["rust@1#unsafe-containment", "hazard"],
]);

for (const action of ReshapeAction.literals) kinds.set(reshapeClause(action), action);

function dependencyRanks(components: Components) {
  const ranks = new Map<string, number>();
  for (const [rank, members] of components.entries()) {
    for (const file of members) {
      let path = file;
      while (!ranks.has(path)) {
        ranks.set(path, rank);
        path = posix.dirname(path);
      }
    }
  }
  return (subject: string) => ranks.get(subject.replace(/\/$/u, "")) ?? components.length;
}

function cycleSummary(path: string, members: readonly string[]) {
  if (members.length === 1) return `Remove the self-import in ${path}.`;
  if (members.length === 2) return `Break the cycle between ${members.join(" and ")}.`;
  return `Break the cycle involving ${members.join(", ") || path}.`;
}

function ceilingSummary({ clause, path, line, observed }: Finding) {
  const size = /\b\d+ lines\b/u.exec(observed)?.[0];
  const length = size ? ` (${size})` : "";
  if (clause === "universal@1#function-ceiling" || observed.includes("function ceiling"))
    return `Split the function at line ${line} in ${path}${length}.`;
  return `Split ${path}${length} by responsibility.`;
}

function summary(kind: FindingKind, finding: Finding, members: readonly string[]) {
  const { path } = finding;
  switch (kind) {
    case "boundary":
      return `Fix the boundary at ${path}:${finding.line}. ${finding.observed}.`;
    case "cycle":
      return cycleSummary(path, members);
    case "ceiling":
      return ceilingSummary(finding);
    case "orphan":
      return `Move ${path} into its owning module.`;
    case "hazard":
      if (!finding.observed.startsWith("Unquarantined")) return finding.message;
      return `Isolate the raw operation in ${path} at line ${finding.line}, column ${finding.column} behind an unsafe/ boundary.`;
    case "example":
      return `Replace the invalid example at ${path} with a safe public export.`;
    case "graduation":
      return `Consider a mechanical rule for the repeated pattern in ${path}.`;
  }
}

function detail(kind: Kind, finding: Finding) {
  const lines = [finding.observed, finding.guidance];
  if (kind === "graduation") {
    lines.push(
      `See ${finding.path} at line ${finding.line} and evidence ${finding.evidence.join(", ")}.`,
      "Define exclusions. Test that the rule flags this pattern and accepts the corrected code.",
    );
  }
  return lines.join("\n");
}

function lexical(a: string, b: string) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function location(step: Candidate) {
  return step.findings[0] ?? step.operations?.[0] ?? { line: 0, column: 0 };
}

function occurrenceOrder(a: Candidate, b: Candidate) {
  const first = location(a);
  const second = location(b);
  return (
    first.line - second.line ||
    first.column - second.column ||
    lexical(a.summary, b.summary) ||
    lexical(a.detail, b.detail) ||
    lexical(identity(a), identity(b))
  );
}

const priority: Record<Kind, number> = {
  cycle: 0,
  boundary: 0,
  complexity: 1,
  ceiling: 2,
  orphan: 2,
  hazard: 3,
  "stale-scope": 4,
  example: 5,
  graduation: 6,
};

export function localStep(step: Pick<RoadmapStep, "subject">) {
  return /(?:^|\/)\.local\//u.test(step.subject);
}

function compare(a: Candidate, b: Candidate) {
  const local = Number(localStep(a)) - Number(localStep(b));
  if (local) return local;
  const phase = priority[a.kind] - priority[b.kind];
  if (phase) return phase;
  if (a.kind === "complexity") return 0;
  return (
    Number(a.advisory) - Number(b.advisory) ||
    a.dependencyRank - b.dependencyRank ||
    lexical(a.kind, b.kind) ||
    lexical(a.subject, b.subject) ||
    occurrenceOrder(a, b)
  );
}

function identity(step: Candidate) {
  const { kind, subject, mechanism, summary, evidence, findings } = step;
  const [finding] = findings;
  if (!finding) return JSON.stringify([kind, subject, mechanism, summary, evidence]);
  return JSON.stringify([finding.fingerprint, finding.line, finding.column]);
}

function ordered(candidates: Candidate[]): RoadmapStep[] {
  const steps = new Map<string, RoadmapStep>();
  for (const candidate of candidates.sort(compare)) {
    const key = identity(candidate);
    const prior = steps.get(key);
    if (prior) {
      steps.set(key, { ...prior, findings: [...prior.findings, ...candidate.findings] });
    } else steps.set(key, { ...candidate, order: steps.size + 1 });
  }
  return [...steps.values()];
}

function advisoryKind({ kind, mechanism }: Advisory): Kind {
  if (mechanism === "complexity" || mechanism === "stale-scope") return mechanism;
  return kind;
}

const packageOwners = Effect.fnUntraced(function* (view: View) {
  const { value: packages } = yield* view.runtime.run(view.graph.packages, ".");
  const roots = packages.value
    .map(({ id, root }) => ({ id, prefix: root === "." ? "" : root + "/" }))
    .sort((a, b) => b.prefix.length - a.prefix.length);
  return (path: string) => roots.find(({ prefix }) => path.startsWith(prefix))?.id ?? null;
}, Effect.mapError(readError));

export const buildRoadmap = Effect.fn("tenet.guide.buildRoadmap")(function* (
  view: View,
  findings: readonly Finding[],
  advisories: readonly Advisory[] = [],
): Effect.fn.Return<Roadmap, GuideError> {
  const { value: components } = yield* view.runtime
    .run(view.graph.orderedComponents, ".")
    .pipe(Effect.mapError(readError));
  const owner = yield* packageOwners(view);
  const rank = dependencyRanks(components.value);
  const candidates: Candidate[] = [];
  for (const finding of findings) {
    const kind = kinds.get(finding.clause);
    if (!kind) continue;
    const subject = finding.path;
    const dependencyRank = rank(subject);
    candidates.push({
      kind,
      subject,
      owner: owner(subject),
      summary: summary(kind, finding, components.value[dependencyRank] ?? []),
      detail: detail(kind, finding),
      dependencyRank,
      findings: [finding],
      advisory: false,
    });
  }
  const scopes = yield* nominationScopes(view).pipe(Effect.mapError(readError));
  for (const advice of advisories) {
    if (advice.kind === "example" && !advice.mechanism && scopes.get(advice.subject) === false)
      continue;
    candidates.push({
      ...advice,
      kind: advisoryKind(advice),
      owner: owner(advice.subject),
      findings: [],
      dependencyRank: rank(advice.subject),
      advisory: true,
    });
  }
  const roadmap = { snapshot: view.snapshot.id, steps: ordered(candidates), gaps: components.gaps };
  // The CLI reconciles steps against sealed findings by object identity.
  yield* encode(Roadmap, roadmap);
  return roadmap;
});
