import { Effect } from "effect";
import type { TopologyNode } from "../../contracts/index.ts";
import { diagnostic, type EdgeUsage, type ImportEdge, type Span } from "../../graph/index.ts";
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

export class Boundaries {
  readonly imports: Dependencies = new Map();

  constructor(readonly check: Inspection) {}

  connect(
    owner: TopologyNode,
    target: TopologyNode,
    at: Span | string,
    usage: EdgeUsage = "runtime",
  ) {
    if (owner === target) return;
    if (usage === "runtime")
      this.imports.getOrInsertComputed(owner.name, () => new Map()).set(target.name, at);
    const pair = owner.name + " → " + target.name;
    if (!accepts(owner.allowed, target))
      this.check.fail(at, "Undeclared dependency " + pair, boundary);
    if (target.allowedConsumers && !accepts(target.allowedConsumers, owner))
      this.check.fail(at, "Disallowed consumer " + pair, boundary);
    if (crossesLane(owner, target))
      this.check.fail(
        at,
        `Cross-lane dependency ${pair} (${owner.lane} → ${target.lane})`,
        boundary,
      );
    if (numericLayer(target.layer) >= numericLayer(owner.layer))
      this.check.fail(
        at,
        `${owner.layer === target.layer ? "Equal" : "Upward"} layer dependency ${pair} (${owner.layer} → ${target.layer})`,
        boundary,
      );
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

export const imports = Effect.fn("tenet.packs.imports")(function* (
  check: Inspection,
  path: string,
) {
  const { read, graph } = check.ctx;
  const result = yield* read.get(graph.imports, path);
  const failed = new Set<string>();
  for (const edge of result.value) {
    if (!broken(edge)) continue;
    if (edge.issue) failed.add(edge.issue.id);
    check.fail(edge, "Unresolved internal import " + edge.specifier, boundary);
  }
  for (const item of result.issues ?? []) {
    if (failed.has(item.id)) continue;
    check.issues.set(item.id, item);
    check.gaps.add(diagnostic(item));
  }
  return result.value;
});
