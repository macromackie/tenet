import { Effect } from "effect";
import type { TopologyNode } from "../../contracts/index.ts";
import type { EdgeUsage, ImportEdge, Span } from "../../graph/index.ts";
import type { Inspection } from "../inspection.ts";

export const boundary = "The dependency bypasses the declared module or package boundary.";

function accepts(names: readonly string[], node: TopologyNode) {
  if (names.includes(node.name) || names.includes("*")) return true;
  if (node.lane && names.includes("lane:" + node.lane)) return true;
  return node.layer !== undefined && names.includes("layer:" + node.layer);
}

function crossesLane(owner: TopologyNode, target: TopologyNode) {
  return owner.lane && target.lane && owner.lane !== target.lane && target.lane !== "shared";
}

function numericLayer(layer: string | undefined) {
  return layer && /^\d+$/u.test(layer) ? Number(layer) : NaN;
}

type Dependencies = Map<string, Map<string, Span | string>>;

function identity(node: TopologyNode) {
  return node.boundary?.id ?? node.name;
}
function restrictions(owner: TopologyNode, target: TopologyNode, test: boolean) {
  if (!owner.boundary) return layers(owner, target);
  const pair = owner.name + " → " + target.name;
  const id = identity(target);
  if (owner.allowed.includes(id)) return [];
  if (owner.boundary.testOnly.includes(id))
    return test ? [] : ["Disallowed test-only dependency " + pair];
  return ["Undeclared dependency " + pair];
}
function layers(owner: TopologyNode, target: TopologyNode) {
  const pair = owner.name + " → " + target.name;
  const problems: string[] = [];
  if (!accepts(owner.allowed, target)) problems.push("Undeclared dependency " + pair);
  if (target.allowedConsumers && !accepts(target.allowedConsumers, owner))
    problems.push("Disallowed consumer " + pair);
  if (crossesLane(owner, target))
    problems.push(`Cross-lane dependency ${pair} (${owner.lane} → ${target.lane})`);
  if (numericLayer(target.layer) >= numericLayer(owner.layer)) {
    const direction = owner.layer === target.layer ? "Equal" : "Upward";
    problems.push(`${direction} layer dependency ${pair} (${owner.layer} → ${target.layer})`);
  }
  return problems;
}

export class Boundaries {
  readonly imports: Dependencies = new Map();

  constructor(readonly check: Inspection) {}

  connect(
    owner: TopologyNode,
    target: TopologyNode,
    at: ImportEdge | string,
    usage: EdgeUsage,
    problems: readonly string[] = [],
    testSource = false,
  ) {
    if (owner === target) return;
    if (usage === "runtime")
      this.imports.getOrInsertComputed(identity(owner), () => new Map()).set(identity(target), at);
    const observed = [
      ...problems,
      ...restrictions(owner, target, usage === "test" && (typeof at === "string" || testSource)),
    ].join(". ");
    if (!observed) return;
    this.fail(owner, target, at, usage, observed);
  }
  private fail(
    owner: TopologyNode,
    target: TopologyNode,
    at: ImportEdge | string,
    usage: EdgeUsage,
    observed: string,
  ) {
    const reverse = this.check.ctx.policy.topology?.edges[identity(target)]?.includes(
      identity(owner),
    );
    const anchor = typeof at === "string" ? observed : at.specifier;
    const move = usage === "test" ? "Move the test" : "Move the dependent code";
    const guidance = reverse
      ? `The topology declares ${target.name} → ${owner.name}. ${move} to ${target.name} to avoid a reverse dependency.`
      : undefined;
    this.check.fail(at, observed, boundary, anchor, guidance);
  }

  cycles() {
    const visited = new Set<string>();
    const stack = new Set<string>();
    const visit = (owner: string) => {
      if (visited.has(owner)) return;
      visited.add(owner);
      stack.add(owner);
      for (const [dependency, edge] of this.imports.get(owner) ?? []) {
        if (stack.has(dependency)) {
          const path = [...stack];
          const loop = [...path.slice(path.indexOf(dependency)), dependency];
          this.check.fail(
            edge,
            "Module cycle " + loop.join(" → "),
            "These modules cannot be ordered independently.",
          );
        } else visit(dependency);
      }
      stack.delete(owner);
    };
    for (const owner of this.imports.keys()) visit(owner);
  }
}

function broken(edge: ImportEdge) {
  if (edge.to || (edge.external && !edge.specifier.startsWith("file:"))) return false;
  return !edge.issue || edge.issue.kind === "resolution";
}

export const imports = Effect.fn("tenet.tools.imports")(function* (
  check: Inspection,
  path: string,
) {
  const { graph } = check.ctx;
  const result = yield* graph.imports(path);
  const failed = new Set<string>();
  for (const edge of result.value) {
    if (!broken(edge)) continue;
    if (edge.issue) failed.add(edge.issue.id);
    check.fail(edge, "Unresolved internal import " + edge.specifier, boundary);
  }
  for (const item of result.issues ?? []) if (!failed.has(item.id)) check.issue(item, true);
  return result.value;
});
