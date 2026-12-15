import { Effect } from "effect";
import { isDeepStrictEqual } from "node:util";
import type { Contract, Policy, Project, View } from "../contracts/index.ts";
import {
  compile,
  evaluateExampleShape,
  examplePrerequisites,
  primitiveRules,
} from "../contracts/index.ts";
import type { Sealed, Row } from "../evidence/index.ts";
import type { FileOperations, PackageNode } from "../graph/index.ts";
import { sorted } from "./dependencies.ts";

export function hazardStatus(policy: Policy, path: string) {
  const declarations = policy.config?.hazard.filter((hazard) => hazard.path === path) ?? [];
  const hazards = sorted(declarations.map((hazard) => hazard.id));
  const boundary = path
    .split("/")
    .slice(0, -1)
    .find((dir) => dir === "unsafe" || dir === "unsafe_");
  const undeclared = boundary !== undefined && hazards.length === 0;
  if (undeclared) hazards.push(`Undeclared hazard in ${boundary}/`);
  return { hazards, undeclared };
}

function affects(path: string, location: string) {
  return (
    location === "." || location === path || path.startsWith(location.replace(/\/$/u, "") + "/")
  );
}

function unrelated(row: Row, last: Sealed, path: string) {
  if (row.scope !== "repository" || row.outcome !== "violated" || row.reason) return false;
  const findings = last.report.findings.filter((f) => last.manifest.links[f.id] === row.id);
  return findings.length > 0 && findings.every((f) => !affects(path, f.path));
}

const verified = Effect.fn("tenet.guide.verified")(function* (
  project: Project,
  last: Sealed,
  path: string,
  contract: Contract,
) {
  if (last.report.findings.some((f) => affects(path, f.path))) return false;
  const checks = yield* examplePrerequisites(project, contract, "head/head");
  const { items } = yield* compile(project, [path], "mechanical");
  const nomination = items.find(
    (item) =>
      item.cell === "head/head" &&
      item.clause === "universal@1#canonical-examples" &&
      item.subject === contract.id,
  );
  if (nomination) checks.push(nomination);
  if (
    !checks.some(
      (item) => item.target === path || item.binding.kind === "native" || item === nomination,
    )
  )
    return false;
  const recorded = new Map(last.manifest.inventory.items.map((item) => [item.id, item]));
  const outcomes = new Map(last.report.obligations.map((row) => [row.id, row]));
  return checks.every((item) => {
    const row = outcomes.get(item.id);
    if (!row || !isDeepStrictEqual(recorded.get(item.id), item)) return false;
    return row.outcome === "holds" || unrelated(row, last, path);
  });
});

function safeOperations(policy: Policy, file: FileOperations) {
  const rules = new Set<string>();
  const imported = new Set<string>();
  for (const { rule } of policy.config?.hazard ?? []) {
    if (primitiveRules.has(rule)) continue;
    const name = rule.replace(/^\.\//u, "");
    rules.add(name);
    const [module, symbol] = name.split("#");
    if (!module || !symbol || /\.(?:[cm]?[jt]s|[jt]sx|py|rs)$/u.test(module)) continue;
    const prefix = module.replace(/^node:/u, "").replaceAll("/", ".");
    imported.add(symbol === "default" ? prefix : prefix + "." + symbol);
  }
  return file.operations.every((op) => {
    if (op.kind !== "call" || rules.has(op.target)) return false;
    if (!imported.has(op.target)) return true;
    return !file.calls.some((call) => call.line === op.line && call.column === op.column);
  });
}

const publicExample = Effect.fn("tenet.guide.publicExample")(function* (
  project: Project,
  path: string,
  owner: PackageNode,
  contract: Contract,
) {
  const { runtime, graph, policy } = project.head;
  if (hazardStatus(policy, path).hazards.length) return false;
  const { value: candidate } = yield* runtime.run(graph.owner, path);
  if (candidate.gaps.length || candidate.value?.manifest !== owner.manifest) return false;
  const { value: facts } = yield* runtime.run(graph.facts, path);
  if (facts.gaps.length) return false;
  const { value: operations } = yield* runtime.run(graph.operations, path);
  if (operations.gaps.length || !operations.value) return false;
  return (
    evaluateExampleShape(contract, facts.value, operations.value) &&
    safeOperations(policy, operations.value)
  );
});

function current({ snapshot, policy }: View, last: Sealed) {
  const { end, inventory } = last.manifest;
  return (
    end === "finished" &&
    last.report.snapshot === snapshot.id &&
    inventory.snapshot === snapshot.id &&
    inventory.policy === policy.digest
  );
}

export const example = Effect.fn("tenet.guide.example")(function* (
  project: Project,
  contracts: readonly Contract[],
  owner: PackageNode | null,
  last: Sealed | null,
) {
  if (!owner || !last || !current(project.head, last)) return null;
  const { snapshot } = project.head;
  for (const contract of contracts) {
    if (!contract.example) continue;
    const path = yield* snapshot.file.input(
      [contract.root, contract.example].filter(Boolean).join("/"),
    );
    if (!(yield* publicExample(project, path, owner, contract))) continue;
    if (yield* verified(project, last, path, contract)) return path;
  }
  return null;
});
