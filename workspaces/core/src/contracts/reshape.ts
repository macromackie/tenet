import { Effect, Schema } from "effect";
import { production } from "./adoption.ts";
import { governed } from "./scope.ts";
import { Standards, Policy } from "./policy.ts";
import { invalid } from "./errors.ts";
import { fingerprint } from "../kernel/index.ts";
import { previewStandards } from "./discover.ts";
import type { Config, Inventory, Obligation, Scope, View } from "./index.ts";
import { compare, decode } from "./validate.ts";

export const ReshapeAction = Schema.Literals([
  "cycle",
  "ceiling",
  "orphan",
  "hazard",
  "example",
  "graduation",
]);
export type ReshapeAction = typeof ReshapeAction.Type;

export function reshapeClause(action: ReshapeAction) {
  return "universal@1#reshape-" + (action === "graduation" ? action : action + "s");
}

export const reshapePolicy = Effect.fn("tenet.contracts.reshapePolicy")(function* (
  policy: Policy,
  standards = previewStandards.get(policy) ?? policy.packs,
) {
  const packs = [...(yield* decode(Standards, standards))].sort((a, b) => compare(a.id, b.id));
  const config: Config = {
    version: 1,
    policy: { profile: "strict" },
    pack: { use: packs.map((pack) => pack.id) },
    hazard: policy.config?.hazard ?? [],
    ...(policy.config?.roles ? { roles: policy.config.roles } : {}),
  };
  const { contracts, topology, decisions = [] } = policy;
  const preview = { config, packs, contracts, topology, decisions };
  return yield* decode(Policy, { ...preview, digest: fingerprint(preview) });
});

export const reshape = Effect.fn("tenet.contracts.reshape")(function* (head: View, scope: Scope) {
  if (scope !== "all") return yield* invalid("Reshape requires all subjects");
  const snapshot = head.snapshot.id;
  const policy = (yield* reshapePolicy(head.policy)).digest;
  const items = ReshapeAction.literals.map((action): Obligation => {
    const clause = reshapeClause(action);
    const identity: Pick<Obligation, "cell" | "clause" | "subject" | "scope"> = {
      cell: "head/head",
      clause,
      subject: ".",
      scope: "repository",
    };
    return {
      ...identity,
      id: fingerprint(identity),
      target: ".",
      binding: { kind: "embedded", rule: clause },
      requirement: fingerprint({ policy, clause }),
    };
  });
  return {
    mode: "reshape",
    scope,
    snapshot,
    policy,
    baseSnapshot: snapshot,
    basePolicy: policy,
    items,
    emptyReason: null,
  } satisfies Inventory;
});

export const nominationScopes = Effect.fn("tenet.contracts.nominationScopes")(function* (
  view: View,
) {
  const contracts = view.policy.contracts.filter((c) => !c.example);
  const applicable = new Map<string, boolean>();
  if (contracts.length) {
    const files = (yield* view.runtime.run(view.snapshot.glob, "**/*")).value;
    const paths = [...(yield* production(view, view.policy, files)).keys()];
    for (const contract of contracts) applicable.set(contract.path, paths.some(governed(contract)));
  }
  return applicable;
});
