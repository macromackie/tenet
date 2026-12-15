import { Effect } from "effect";
import {
  findStaleScopes,
  governed,
  type Contract,
  ReshapeAction,
  reshapeClause,
  type Rule,
} from "../../contracts/index.ts";
import type { OperationRef } from "../../graph/index.ts";
import { type Check, type Inspection, unsafe } from "../inspection.ts";
import { validateExample } from "./examples.ts";
import { hazardPredicate, operations } from "./hazard-operations.ts";
import { ranked, risky, type Candidate } from "./complexity.ts";
import { productionFiles } from "./production.ts";
import { orphans } from "./orphans.ts";
import { hazards as structural } from "./hazards.ts";
import { cycle, fileSize, functionSize } from "./rules.ts";

const ordered = Effect.fn("tenet.packs.reshape.ordered")(function* (check: Inspection) {
  const { read, graph } = check.ctx;
  return check.resolved(yield* read.get(graph.orderedComponents, "."));
});

const cycles = Effect.fn("tenet.packs.reshape.cycles")(function* (check: Inspection) {
  const { graph, read } = check.ctx;
  const runtime = check.resolved(yield* read.get(graph.runtimeComponents, "."));
  const cyclic = new Set(runtime.map((group) => group[0]));
  const groups = (yield* ordered(check)).filter((group) => cyclic.has(group[0]));
  check.support.cycles = groups;
  for (const group of groups) {
    const first = group[0];
    if (first) cycle(check, first, group);
  }
});

const ceilings = Effect.fn("tenet.packs.reshape.ceilings")(function* (check: Inspection) {
  const { graph, read } = check.ctx;
  const candidates: Candidate[] = [];
  const paths = yield* productionFiles(
    check,
    (yield* read.get(graph.orderedComponents, ".")).value.flat(),
  );
  for (const path of paths) {
    if (check.declared(path)) continue;
    const result = yield* read.get(graph.metrics, path);
    const file = check.resolved(result);
    if (!file) continue;
    fileSize(check, path, file.lines);
    if (result.gaps.length) continue;
    for (const symbol of file.symbols)
      functionSize(
        check,
        symbol,
        file.complexity.find((f) => f.line === symbol.line && f.name === symbol.name),
      );
    for (const fn of file.complexity) if (risky(fn)) candidates.push({ ...fn, path });
  }
  check.support.advisories = ranked(candidates);
});

const outside = Effect.fn("tenet.packs.reshape.outside")(function* (check: Inspection) {
  const found: OperationRef[] = [];
  for (const path of (yield* ordered(check)).flat()) {
    if (unsafe.test(path)) continue;
    const { value: file } = yield* operations(check, path);
    if (!file) continue;
    for (const op of file.operations.filter(hazardPredicate(check, file))) found.push(op);
  }
  return found;
});

function nomination(subject: string, name: string) {
  return {
    kind: "example",
    subject,
    summary: `Nominate a canonical example for ${name}.`,
    detail: "Choose a safe, executable public export in scope and verify it against the contract.",
  };
}

function hasProduction(contract: Contract, paths: string[]) {
  return paths.some(governed(contract));
}

const productionOwners = Effect.fnUntraced(function* (check: Inspection, production: string[]) {
  const { graph, read } = check.ctx;
  const owners = new Set<string>();
  for (const path of production) {
    const owner = check.resolved(yield* read.get(graph.owner, path));
    if (owner) owners.add(owner.manifest);
  }
  return owners;
});

const examples = Effect.fn("tenet.packs.reshape.examples")(function* (check: Inspection) {
  const { policy, graph, read, snapshot } = check.ctx;
  const files = yield* read.get(snapshot.glob, "**/*");
  const production = yield* productionFiles(check, files);
  const packages = check.resolved(yield* read.get(graph.packages, "."));
  const uncovered = yield* productionOwners(check, production);
  const advisories = [];
  for (const { path, id, glob } of findStaleScopes(policy.contracts, files)) {
    advisories.push({
      kind: "example",
      mechanism: "stale-scope",
      subject: path,
      summary: `Stale scope in ${id}. ${glob} matches no tracked files.`,
      detail: "Check for moved files and update the governs pattern before choosing an example.",
      evidence: [glob],
    });
  }
  for (const contract of policy.contracts) {
    const path = yield* validateExample(check, contract);
    if (!path) {
      if (hasProduction(contract, production))
        advisories.push(nomination(contract.path, contract.id));
      continue;
    }
    const owner = check.resolved(yield* read.get(graph.owner, path));
    if (owner) uncovered.delete(owner.manifest);
  }
  for (const pkg of packages) {
    if (uncovered.has(pkg.manifest)) advisories.push(nomination(pkg.manifest, pkg.id));
  }
  if (production.length && packages.length + policy.contracts.length === 0)
    advisories.push(nomination(".", "this repository"));
  check.support.advisories = advisories;
});

const graduation = Effect.fn("tenet.packs.reshape.graduation")(function* (check: Inspection) {
  const groups = new Map<string, OperationRef[]>();
  for (const op of yield* outside(check)) {
    const kind = op.kind === "call" ? op.target : op.kind;
    groups.getOrInsertComputed(kind, () => []).push(op);
  }
  const advisories = [];
  for (const [kind, ops] of groups) {
    const paths = [...new Set(ops.map((op) => op.path))];
    if (ops.length < 3 || paths.length < 2) continue;
    advisories.push({
      kind: "graduation",
      subject: paths[0] ?? ".",
      summary: `Consider a mechanical rule for repeated ${kind} operations.`,
      detail: `Found ${ops.length} ${kind} operations in ${paths.join(", ")}. Test that the rule flags a raw operation and accepts a safe wrapper. Exclude quarantined implementations.`,
      mechanism: kind,
      paths,
      operations: ops,
      exclusions: ["unsafe/", "unsafe_/"],
      evidence: ops.map((op) => op.id),
    });
  }
  check.support.advisories = advisories;
});

const hazards = Effect.fn("tenet.packs.reshape.hazards")(function* (check: Inspection) {
  yield* structural(check);
  const confirmed = new Set(check.failures.map((d) => d.anchor));
  const advisories = [];
  for (const op of yield* outside(check)) {
    if (confirmed.has(op.id)) continue;
    if (["eval", "dynamic-import", "unsafe-block"].includes(op.kind)) {
      check.fail(
        op,
        `Unquarantined ${op.kind} operation ${op.target}`,
        "Callers can execute the operation without a safe entry.",
        op.id,
      );
      continue;
    }
    advisories.push({
      kind: "hazard",
      subject: op.path,
      summary: `Consider isolating ${op.target} in ${op.path}.`,
      detail: `Review the ${op.kind} operation at line ${op.line} and its safety checks before declaring a hazard.`,
      mechanism: op.kind,
      paths: [op.path],
      operations: [op],
      evidence: [op.id],
    });
  }
  check.support.advisories = advisories;
});

const actions: Record<ReshapeAction, [string, Check]> = {
  cycle: ["Break runtime cycles and remove self-imports.", cycles],
  ceiling: [
    "Split files above 300 lines and functions above 50 lines by responsibility.",
    ceilings,
  ],
  orphan: ["Move helpers and types into their owning modules.", orphans],
  hazard: ["Isolate the operation under unsafe/ behind a safe entry.", hazards],
  example: ["Choose a safe example with the required public export.", examples],
  graduation: ["Consider a mechanical check for repeated operations.", graduation],
};

export const previews = ReshapeAction.literals.map((action) => {
  const [text, inspect] = actions[action];
  const rule: Rule = {
    clause: reshapeClause(action),
    domain: "repository",
    scope: "repository",
    tool: null,
    text,
  };
  return { rule, inspect };
});
