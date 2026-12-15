import { Effect } from "effect";
import type { Inspection } from "../inspection.ts";

export const packageBoundaries = Effect.fn("tenet.packs.packageBoundaries")(function* (
  check: Inspection,
) {
  const {
    path,
    ctx: { read, graph },
  } = check;
  if (!path.endsWith(".py")) return;
  const imports = check.resolved(yield* read.get(graph.imports, path));
  const owner = check.resolved(yield* read.get(graph.owner, path));
  for (const edge of imports) {
    if (!edge.to) continue;
    const target = check.resolved(yield* read.get(graph.owner, edge.to));
    const relative = edge.specifier.startsWith(".");
    const privateName = /(?:^|\.)_[^_.]/u.test(edge.specifier);
    const samePackage = owner?.manifest === target?.manifest;
    const sameDir =
      path.slice(0, path.lastIndexOf("/") + 1) === edge.to.slice(0, edge.to.lastIndexOf("/") + 1);
    if ((privateName && !sameDir) || (relative && !samePackage))
      check.fail(
        edge,
        "Import crosses a Python package boundary " + edge.specifier,
        "Private dependencies tie packages to each other's implementation.",
      );
  }
});
