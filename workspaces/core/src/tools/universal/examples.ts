import type { ProbeReceipt } from "../receipt.ts";
import { Effect } from "effect";
import * as C from "../../contracts/index.ts";
import { type Inspection, under, unsafe } from "../inspection.ts";
import { hazardPredicate, operations } from "./hazard-operations.ts";

const risk = "Contributors could copy an invalid or unsafe example.";

export const examples = Effect.fn("tenet.tools.examples")(function* (check: Inspection) {
  const { policy } = check.ctx;
  const contract = policy.contracts.find((c) => c.id === check.item.id);
  if (!contract) {
    check.gaps.add("Missing contract " + check.item.id);
    return;
  }
  if (!contract.example) {
    check.gaps.add("No example nominated for " + contract.id);
    return;
  }
  yield* validateExample(check, contract);
});

const validateExample = Effect.fn("tenet.tools.validateExample")(function* (
  check: Inspection,
  contract: C.Policy["contracts"][number],
) {
  const { example, root } = contract;
  if (!example) return;
  const path = under(root, example);
  if (example.startsWith("/") || example.split("/").includes("..") || !C.governed(contract)(path))
    return check.fail(contract.path, "Example outside owner " + path, risk);
  if (unsafe.test(path) || check.declared(path))
    return check.fail(path, "Hazardous example " + path, risk);

  return yield* validateSource(check, contract, path);
});

const validateSource = Effect.fn("tenet.tools.validateSource")(function* (
  check: Inspection,
  contract: C.Policy["contracts"][number],
  path: string,
) {
  const { snapshot, graph } = check.ctx;
  const entry = snapshot.file(path);
  if (!entry || entry.mode === "symlink")
    return check.fail(contract.path, "Missing regular example " + path, risk);
  const result = yield* graph.facts(path);
  const facts = check.resolved(result);
  if (!facts || result.gaps.some((g) => g.includes("Oxc:") || g.includes("unresolved import")))
    return check.fail(path, "Invalid example " + path, risk);
  const { value: file, gaps } = yield* operations(check, path);
  if (!file) return;
  if (!C.evaluateExampleShape(contract, facts, file))
    return check.fail(path, "Example lacks the required public export in " + path, risk);
  const op = file.operations.find(hazardPredicate(check, file));
  if (op) return check.fail(op, "Hazardous example contains " + op.target + " in " + path, risk);
  if (!gaps.length) return path;
});

export const canonicalExampleCoverage = Effect.fn("tenet.tools.canonicalExampleCoverage")(
  (check: Inspection) =>
    Effect.sync(() => {
      const { item } = check;
      if (!item.nominated)
        check.fail(
          item.path ?? item.target,
          "No canonical example for " + item.target + ".",
          "Contributors have no nominated implementation to follow.",
          item.id,
        );
    }),
);

function prerequisiteCause(reason: string) {
  const detail = /^.+?:\d+:\d+ (.+)$/u.exec(reason)?.[1];
  if (!detail) return;
  if (detail.includes("unresolved aggregate export")) return "unresolved aggregate exports";
  return /^(unsupported dynamic callee|dynamic member binding|non-literal dynamic import)/iu.exec(
    detail,
  )?.[1];
}

// These sites already have a full explanation in a prerequisite receipt.
// Retain its one-based gap numbers so every nomination points to the exact subset.
export function groupSites(receipt: ProbeReceipt, gaps: Set<string>, sites: Set<string>) {
  const grouped = new Map<string, Map<string, number>>();
  for (const [index, reason] of receipt.gaps.entries()) {
    if (sites.has(reason) || reason.startsWith("Base: ")) continue;
    const cause = prerequisiteCause(reason);
    if (!cause) continue;
    const label = receipt.adapter + " · " + reason;
    const key = gaps.has(reason) ? reason : label;
    if (gaps.has(key)) grouped.getOrInsertComputed(cause, () => new Map()).set(key, index + 1);
  }
  for (const [cause, items] of grouped) {
    if (items.size < 2) continue;
    for (const item of items.keys()) gaps.delete(item);
    const reference = receipt.adapter + " " + receipt.key;
    const numbers = [...items.values()].join(", ");
    gaps.add(`${items.size} ${cause} in ${reference} (gaps ${numbers})`);
  }
}
