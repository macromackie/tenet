import { Effect } from "effect";
import { matchesHazard, pathsFor } from "../../contracts/index.ts";
import { source, type Inspection } from "../inspection.ts";
import { operations } from "./hazard-operations.ts";

const primitives = new Set(["raw-sql", "child-process", "eval"]);

export const hazardDiscovery = Effect.fnUntraced(function* (check: Inspection) {
  const { snapshot, policy } = check.ctx;
  const files = snapshot.glob("**/*").filter((path) => source.test(path));
  const targets = yield* pathsFor(check.ctx, policy, files);
  for (const [index, { role, target: path, gap }] of targets.entries()) {
    if (index && index % 16 === 0) yield* Effect.yieldNow;
    if (gap) check.gaps.add(gap);
    if (role !== "production") continue;
    yield* inspect(check, path);
  }
});

const inspect = Effect.fnUntraced(function* (check: Inspection, path: string) {
  const hazards = check.ctx.policy.config?.hazard ?? [];
  const { value: file } = yield* operations(check, path);
  if (!file) return;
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
});
