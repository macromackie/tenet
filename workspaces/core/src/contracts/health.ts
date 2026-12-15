import { Schema } from "effect";
import { LanguageCoverage, languageCoverage } from "./languages.ts";
import type { Policy } from "./policy.ts";
import { ScopeHealth, scopeHealth } from "./stale.ts";
import { Text } from "./validate.ts";

const Miss = Schema.Struct({ contract: Text, path: Text, glob: Text });
export const Health = Schema.Struct({
  languages: Schema.Array(LanguageCoverage),
  scopes: Schema.Array(ScopeHealth),
  unmatched_includes: Schema.Array(Miss),
  ineffective_exclusions: Schema.Array(Miss),
  empty_scopes: Schema.Array(Text),
  legacy_config: Schema.optionalKey(Schema.Array(Text)),
});
export type Health = typeof Health.Type;

export function health(policy: Policy, paths: readonly string[]): Health {
  const scopes = scopeHealth(policy.contracts, paths);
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
