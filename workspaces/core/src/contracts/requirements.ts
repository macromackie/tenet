import { Effect } from "effect";
import { fingerprint, type Digest } from "../kernel/index.ts";
import { applies } from "./targets.ts";
import { contractMetadataDigest, type PolicyIndex } from "./changes.ts";
import type { Binding, Cell, Contract, Obligation, Policy, Rule, Standard } from "./index.ts";
import type { Subject } from "./subjects.ts";
import { unique } from "./validate.ts";

export const canonical = "universal@1#canonical-examples";

export type Requirement = {
  clause: string;
  path?: string;
  contract?: Contract;
  binding: Binding;
  domain: Rule["domain"];
  scope: string;
  applies: (path: string) => boolean;
  revision: Digest;
};

function inputs(policy: Policy, clause: string) {
  const hazards = policy.config?.hazard ?? [];
  switch (clause) {
    case "universal@1#module-dag":
    case "universal@1#no-orphan-helpers":
      return policy.topology;
    case "universal@1#hazard-containment":
      return hazards;
    case canonical:
      return hazards.map(({ path, rule }) => ({ path, rule }));
    case "universal@1#file-ceiling":
    case "universal@1#function-ceiling":
    case "rust@1#unsafe-containment":
      return hazards.map((h) => h.path).sort();
    default:
      return null;
  }
}

function* packRequirements(policy: Policy, pack: Standard) {
  for (const rule of pack.rules) {
    const { clause, scope, domain, tool } = rule;
    const binding: Binding =
      tool === null ? { kind: "embedded", rule: clause } : { kind: "native", tool };
    const revision = fingerprint({ rule, digest: pack.digest, inputs: inputs(policy, clause) });
    const base: Requirement = {
      clause,
      scope,
      domain: tool ? "package" : domain,
      binding,
      revision,
      applies: (path) => applies(clause, path),
    };
    if (clause !== canonical) {
      yield base;
      continue;
    }
    for (const contract of policy.contracts) {
      const metadata = contractMetadataDigest(contract);
      const { example, exampleSpec = null } = contract;
      yield {
        ...base,
        contract,
        revision: fingerprint({ revision, metadata, example, exampleSpec }),
      };
    }
  }
}

export const requirements = Effect.fn("tenet.contracts.requirements")(function* ({
  policy,
  entries,
}: PolicyIndex) {
  const result = new Map<string, Requirement>();
  const seen = new Set<string>();
  const add = Effect.fnUntraced(function* (r: Requirement) {
    const key = JSON.stringify([r.clause, r.scope, r.contract?.id]);
    yield* unique(seen, key, "requirement");
    result.set(key, r);
  });
  for (const pack of policy.packs) {
    for (const rule of packRequirements(policy, pack)) yield* add(rule);
  }
  for (const [id, { clause, applies, contract, effective }] of entries) {
    const { command } = clause;
    const binding: Binding =
      command === null ? { kind: "semantic" } : { kind: "declared", command };
    yield* add({
      clause: id,
      path: contract.path,
      domain: "file",
      scope: "file",
      binding,
      revision: effective,
      applies,
    });
  }
  return result;
});

export function obligation(
  rule: Requirement,
  cell: Cell,
  { subject, target, discovery }: Subject,
): Obligation | null {
  const { clause, revision: requirement } = rule;
  if (!rule.applies(target)) return null;
  const scope = discovery ? "discovery" : rule.scope;
  const binding: Binding = discovery ? { kind: "embedded", rule: clause } : rule.binding;
  const id = fingerprint({ cell, clause, subject, scope });
  return { id, cell, clause, subject, scope, requirement, binding, target };
}

export function emit(
  items: Obligation[],
  rule: Requirement,
  cell: Cell,
  subjects: readonly Subject[],
) {
  for (const subject of subjects) {
    const item = obligation(rule, cell, subject);
    if (item) items.push(item);
  }
}
