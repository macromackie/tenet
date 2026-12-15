import { Effect } from "effect";
import * as C from "../../contracts/index.ts";
import { type Inspection, under, unsafe } from "../inspection.ts";
import { hazardPredicate, operations } from "./hazard-operations.ts";

const risk = "Contributors could copy an invalid or unsafe example.";

export const examples = Effect.fn("tenet.packs.examples")(function* (check: Inspection) {
  const { policy } = check.ctx;
  const contract = policy.contracts.find((c) => c.id === check.item.subject);
  if (!contract) {
    check.gaps.add("Missing contract " + check.item.subject);
    return;
  }
  if (!contract.example) {
    check.gaps.add("No example nominated for " + contract.id);
    return;
  }
  check.support.example = under(contract.root, contract.example);
  yield* validateExample(check, contract);
});

export const validateExample = Effect.fn("tenet.packs.validateExample")(function* (
  check: Inspection,
  contract: C.Contract,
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

const validateSource = Effect.fn("tenet.packs.validateSource")(function* (
  check: Inspection,
  contract: C.Contract,
  path: string,
) {
  const { read, snapshot, graph } = check.ctx;
  const entry = yield* read.get(snapshot.file, path);
  if (!entry || entry.mode === "symlink")
    return check.fail(contract.path, "Missing regular example " + path, risk);
  const result = yield* read.get(graph.facts, path);
  const facts = check.resolved(result);
  if (!facts || result.gaps.some((g) => g.includes("Oxc:") || g.includes("unresolved import")))
    return check.fail(path, "Invalid example " + path, risk);
  if (facts.imports.every((e) => e.erased || e.external)) check.support.noRuntimeImports = path;
  const { value: file, gaps } = yield* operations(check, path);
  if (!file) return;
  if (!C.evaluateExampleShape(contract, facts, file))
    return check.fail(path, "Example lacks the required public export in " + path, risk);
  const op = file.operations.find(hazardPredicate(check, file));
  if (op) return check.fail(op, "Hazardous example contains " + op.target + " in " + path, risk);
  if (!gaps.length) return path;
});
