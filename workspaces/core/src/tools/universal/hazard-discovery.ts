import { Effect } from "effect";
import { matchesHazard } from "../../contracts/index.ts";
import { source, type Inspection } from "../inspection.ts";
import { operations } from "./hazard-operations.ts";

const primitives = new Set(["raw-sql", "child-process", "eval"]);

export const hazardDiscovery = Effect.fnUntraced(function* (check: Inspection) {
  const { snapshot, policy } = check.ctx;
  const hazards = policy.config?.hazard ?? [];
  for (const path of snapshot.glob("**/*")) {
    if (!source.test(path)) continue;
    const { value: file } = yield* operations(check, path);
    if (!file) continue;
    for (const op of file.operations) {
      if (!primitives.has(op.kind)) continue;
      if (
        hazards.some((h) => h.path === path && matchesHazard({ rule: h.rule, operation: op, file }))
      )
        continue;
      check.fail(
        op,
        "Undeclared " + op.kind + " operation " + op.target + ".",
        "Callers bypass the reviewed safety boundary.",
        op.id.slice(0, op.id.lastIndexOf("#")),
      );
    }
  }
});
