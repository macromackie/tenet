import { Effect, Schema } from "effect";
import { LanguageCoverage, languageCoverage } from "./language-coverage.ts";
import { contractsError } from "../policy/errors.ts";
import type { View } from "../policy/project-view.ts";
import { Pressure, pressure } from "./policy-pressure.ts";
import { ScopeHealth, type Policy } from "../policy/policy-schema.ts";
import { memberships, pathsOf } from "../policy/scope-membership.ts";
import { Text } from "../policy/policy-values.ts";

const Miss = Schema.Struct({ contract: Text, path: Text, glob: Text });
export const Health = Schema.Struct({
  pressure: Schema.optionalKey(Pressure),
  languages: Schema.Array(LanguageCoverage),
  scopes: Schema.Array(ScopeHealth),
  unmatched_includes: Schema.Array(Miss),
  ineffective_exclusions: Schema.Array(Miss),
  empty_scopes: Schema.Array(Text),
  legacy_config: Schema.optionalKey(Schema.Array(Text)),
});
export type Health = typeof Health.Type;

const inspectHealth = Effect.fn("tenet.contracts.health")(function* (view: View) {
  const paths = pathsOf(view.snapshot);
  const scopes = memberships({ contracts: view.policy.contracts, paths });
  return {
    ...summary({ policy: view.policy, paths, scopes }),
    pressure: yield* pressure({ view, scopes }),
  };
}, Effect.mapError(contractsError));

export function health(view: View): ReturnType<typeof inspectHealth>;
export function health(policy: Policy, paths: readonly string[]): Health;
export function health(...args: [View] | [Policy, readonly string[]]) {
  if (args.length === 1) return inspectHealth(args[0]);
  const [policy, paths] = args;
  return summary({ policy, paths, scopes: memberships({ contracts: policy.contracts, paths }) });
}

function summary({
  policy,
  paths,
  scopes: members,
}: {
  policy: Policy;
  paths: readonly string[];
  scopes: ReturnType<typeof memberships>;
}): Health {
  const scopes = members.map((match) => match.health);
  const unmatched_includes: (typeof Miss.Type)[] = [];
  const ineffective_exclusions: (typeof Miss.Type)[] = [];
  const empty_scopes: string[] = [];
  for (const { contract, path, matched, patterns } of scopes) {
    if (!matched) empty_scopes.push(contract);
    for (const { glob, kind, matches } of patterns) {
      if (matches) continue;
      const missed = kind === "include" ? unmatched_includes : ineffective_exclusions;
      missed.push({ contract, path, glob });
    }
  }
  const languages = languageCoverage(paths, policy.config?.pack.use);
  const result = { languages, scopes, unmatched_includes, ineffective_exclusions, empty_scopes };
  if (policy.legacy_config) return { ...result, legacy_config: policy.legacy_config };
  return result;
}
