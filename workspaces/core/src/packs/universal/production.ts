import { Effect } from "effect";
import { explicitRoles } from "../../contracts/index.ts";
import { type Inspection, source } from "../inspection.ts";

export const productionFiles = Effect.fnUntraced(function* (
  check: Inspection,
  paths: readonly string[],
) {
  const { graph, read, policy } = check.ctx;
  const explicit = explicitRoles(policy.config?.roles);
  const result: string[] = [];
  for (const path of paths) {
    if (!source.test(path)) continue;
    const role = explicit(path)[0] ?? check.resolved(yield* read.get(graph.role, path)).role;
    if (role === "production") result.push(path);
  }
  return result;
});
