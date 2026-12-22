import { Effect } from "effect";
import type { Contract } from "../policy/policy-schema.ts";
import type { View } from "../policy/project-view.ts";
import type { PackageNode } from "../../graph/index.ts";
import { moduleAt } from "./guide.ts";

type Context = {
  view: View;
  path: string;
  owner: PackageNode | null;
  contracts: readonly Contract[];
  reverse: readonly string[];
};

export const footprint = Effect.fnUntraced(function* ({
  view,
  path,
  owner,
  contracts,
  reverse,
}: Context) {
  const reasons = new Map<string, string>();
  for (const file of reverse) {
    const { role } = (yield* view.graph.role(file)).value;
    let reason = "consumer";
    if (role === "test") reason = "verification";
    if (role === "generated") reason = "generated consumer";
    reasons.set(file, reason);
  }
  if (owner) {
    reasons.set(owner.manifest, "package manifest");
    const { topology } = view.policy;
    const module = moduleAt(topology, path)?.name;
    for (const entry of owner.entries) {
      if (moduleAt(topology, entry)?.name === module) reasons.set(entry, "public entry");
    }
  }
  entries({ contracts, reasons });
  reasons.delete(path);
  const footprint = [...reasons.keys()].sort();
  const edits = [
    { path, reason: "implementation" },
    ...Array.from(reasons, ([path, reason]) => ({ path, reason })),
  ];
  return { footprint, edits };
});

function entries({
  contracts,
  reasons,
}: {
  contracts: readonly Contract[];
  reasons: Map<string, string>;
}) {
  for (const contract of contracts) {
    reasons.set(contract.path, "governing contract");
    for (const file of contract.clauses.flatMap((c) => c.checkFiles ?? []))
      reasons.set(file, "declared check");
    for (const kind of ["runtime", "external", "build"] as const)
      for (const file of contract.entries?.[kind] ?? []) reasons.set(file, kind + " entry");
  }
}
