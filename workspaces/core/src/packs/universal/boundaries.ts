import { Effect } from "effect";
import type { TopologyNode } from "../../contracts/index.ts";
import type { Span } from "../../graph/index.ts";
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

  connect(owner: TopologyNode, target: TopologyNode, at: Span | string) {
    if (owner === target) return;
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
    if (numericLayer(target.layer) > numericLayer(owner.layer))
      this.check.fail(
        at,
        `Upward layer dependency ${pair} (${owner.layer} → ${target.layer})`,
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

function reportGaps(check: Inspection, path: string, gaps: readonly string[]) {
  for (const gap of gaps) {
    const location =
      /:(\d+):(\d+) (?:non-literal (?:import|require)|invalid import specifier|Oxc:)/u.exec(gap);
    if (location) {
      check.fail(
        { path, line: Number(location[1]), column: Number(location[2]) },
        gap,
        "The module loader cannot be checked statically.",
      );
    } else if (!gap.includes(" unresolved import ")) check.gaps.add(gap);
  }
}

export const imports = Effect.fn("tenet.packs.imports")(function* (
  check: Inspection,
  path: string,
) {
  const { read, graph } = check.ctx;
  const facts = yield* read.get(graph.facts, path);
  reportGaps(check, path, facts.gaps);
  if (!facts.value) check.gaps.add("Unavailable source facts for " + path);
  const edges = facts.value?.imports ?? [];
  for (const edge of edges) {
    if (!edge.to && (!edge.external || edge.specifier.startsWith("file:")))
      check.fail(edge, "Unresolved internal import " + edge.specifier, boundary);
  }
  return edges;
});
