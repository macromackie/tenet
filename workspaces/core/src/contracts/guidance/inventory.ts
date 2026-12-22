import type { FileOperations, GraphError } from "../../graph/index.ts";
import { Effect, Struct } from "effect";
import { posix } from "node:path";
import type {
  Contract,
  ContractInventory,
  EffectiveContract,
  ExampleVisibility,
} from "../policy/policy-schema.ts";
import type { View } from "../policy/project-view.ts";
import { memberships, pathsOf, type Membership } from "../policy/scope-membership.ts";
import { ancestors } from "../policy/tenet-config.ts";
import { authorityRule } from "../planning/contract-claims.ts";
import { titleOf } from "./ranking.ts";
import { validateExample } from "../policy/discover.ts";
import { hazardousOperation } from "../policy/hazards.ts";
import { evaluateExampleShape, hazardStatus, type ExampleEvidence } from "./examples.ts";
import { exampleClaimId } from "../planning/example-claims.ts";

function comparison(clause: string): "authority" | "ceiling" | "regression" {
  if (clause === authorityRule) return "authority";
  return clause.endsWith("-ceiling") ? "ceiling" : "regression";
}

function describe({ doc, health }: Membership): Omit<EffectiveContract, "example"> {
  const { id, owner, root, kind, path, sourceHash, shared } = doc;
  return {
    id,
    owner,
    root,
    kind,
    path,
    sourceHash,
    shared,
    title: titleOf(doc),
    matched: health.matched,
    patterns: health.patterns,
    clauses: doc.clauses.map((clause) => ({
      ...Struct.omit(clause, ["text", "scope"]),
      heading: clause.text.split("\n", 1)[0]?.trim() || clause.id,
      comparison: "regression",
    })),
  };
}

type Candidate = { view: View; contract: Contract; path: string };

const inspect = Effect.fnUntraced(function* ({ view, contract, path }: Candidate) {
  const { graph, snapshot } = view;
  const valid = yield* Effect.result(validateExample(contract, snapshot, graph.owner));
  if (valid._tag === "Failure") return [valid.failure.message];
  const role = yield* graph.role(path);
  if (role.gaps.length) return role.gaps;
  if (role.value.role !== "production") return ["Example has role " + role.value.role];
  const facts = yield* graph.facts(path);
  const operations = yield* graph.operations(path);
  if (facts.gaps.length || operations.gaps.length) return [...facts.gaps, ...operations.gaps];
  if (!operations.value || !evaluateExampleShape(contract, facts.value, operations.value))
    return ["Example lacks the required public export"];
  return yield* hazardsIn({ view, path });
});

const hazardsIn = Effect.fnUntraced(function* ({ view, path }: Pick<Candidate, "view" | "path">) {
  const { graph, policy } = view;
  const hazards = policy.config?.hazard ?? [];
  const visited = new Set([path]);
  for (const target of visited) {
    if (hazardStatus(policy, target).hazards.length)
      return ["Hazardous example dependency " + target];
    const source = (yield* graph.source(target)).value;
    if (source && /^\s*(?:\/\/+|#|\/\*+|\*)?\s*\u26A0 HAZARD/mu.test(source))
      return ["Hazard marker in " + target];
    const file = (yield* graph.operations(target)).value;
    if (!file) continue;
    const hazard = file.operations.find((operation) =>
      hazardousOperation({ hazards, operation, file }),
    );
    if (hazard) return ["Hazardous operation " + hazard.target + " in " + target];
    yield* dependencies({ file, view, visited });
  }
  return [];
});

const dependencies = Effect.fnUntraced(function* ({
  file,
  view,
  visited,
}: {
  file: FileOperations;
  view: View;
  visited: Set<string>;
}) {
  const imports = yield* view.graph.imports(file.path);
  for (const edge of imports.value) if (edge.to && edge.sideEffectOnly) visited.add(edge.to);
  for (const call of file.calls) if (call.targetPath) visited.add(call.targetPath);
  // Linked operations identify the actual callee behind a re-export.
  for (const op of file.operations) {
    const separator = op.target.lastIndexOf("#");
    const origin = op.target.slice(0, separator);
    if (separator > 0 && view.snapshot.file(origin)) visited.add(origin);
  }
});

type Browser = { view: View; evidence: readonly ExampleEvidence[]; unavailable: boolean };

const visibility = Effect.fnUntraced(function* ({
  view,
  contract,
  path,
  evidence,
  unavailable,
}: Candidate & Browser): Effect.fn.Return<ExampleVisibility, GraphError> {
  const proof = evidence.find((e) => e.contract === contract.id && e.path === path);
  if (proof && "reasons" in proof && proof.reasons.length)
    return { state: "withheld", reasons: proof.reasons };
  const reasons = yield* inspect({ view, contract, path });
  if (reasons.length) return { state: "withheld", reasons };
  if (unavailable) return { state: "withheld", reasons: ["Check history unavailable"] };
  if (!proof || !("claim" in proof)) return { state: "nominated" };
  if (proof.claim !== exampleClaimId("head/head", contract.id, path))
    return { state: "withheld", reasons: ["Mismatched example claim"] };
  return { state: "verified", claim: proof.claim };
});

export const inventory = Effect.fnUntraced(function* (input: Browser) {
  const { policy, snapshot } = input.view;
  const contracts: EffectiveContract[] = [];
  const examples = new Map<string, ExampleVisibility>();
  for (const match of memberships({ contracts: policy.contracts, paths: pathsOf(snapshot) })) {
    const contract = match.doc;
    const spec = contract.exampleSpec;
    let example: EffectiveContract["example"] = null;
    if (spec) {
      const path = posix.join(contract.root, spec.path);
      const result = yield* visibility({ ...input, contract, path });
      example = { spec, visibility: result };
      examples.set(contract.id, result);
    }
    contracts.push({ ...describe(match), example });
  }
  const packs = policy.packs.map(({ id, digest, rules }) => ({
    id,
    digest,
    parents: ancestors(id),
    rules: rules.map((rule) => ({ rule, comparison: comparison(rule.clause) })),
  }));
  const result: ContractInventory = { schema: "tenet.inventory/1", contracts, packs };
  return { inventory: result, examples };
});
