import { Effect } from "effect";
import type { PackageNode } from "../graph/index.ts";
import type * as C from "../contracts/index.ts";
import { contents } from "./inspection.ts";
import { configPaths, configProblems } from "./typescript/rules.ts";

export const readText = Effect.fn("tenet.tools.readText")(function* (view: C.View, path: string) {
  const entry = view.snapshot.file(path);
  return yield* contents(view.snapshot, entry);
});

const competitors =
  /(?:^|\/)(?:\.(?:eslintrc|prettierrc)(?:\..*)?|(?:eslint|prettier)\.config\..+|biome\.jsonc?|\.flake8|\.pylintrc|mypy\.ini|\.mypy\.ini|pyrightconfig\.json)$/u;
const legacy = /(?:^|\/)(?:\.tenet\.toml|tenet\.(?:json|ya?ml)|tenet\.config\..+)$/u;

export const conflicts = Effect.fn("tenet.tools.conflicts")(function* (
  view: C.View,
  paths: readonly string[],
  packages: readonly PackageNode[],
) {
  const issues: string[] = [];
  const configs = new Set<string>();
  for (const path of paths) {
    if (competitors.test(path))
      issues.push("Conflicting formatter or linter configuration " + path);
    if (legacy.test(path)) issues.push("Legacy Tenet configuration " + path);
    if (/(?:^|\/)tsconfig\.json$/u.test(path)) configs.add(path);
  }
  issues.push(...missingConfigs(packages, paths, configs));
  for (const path of configs) {
    const { problems, gaps } = yield* configProblems(view, path);
    issues.push(...problems, ...gaps);
  }
  return issues;
});

function missingConfigs(
  packages: readonly PackageNode[],
  paths: readonly string[],
  configs: Set<string>,
) {
  const issues: string[] = [];
  for (const pkg of packages) {
    if (pkg.isPrivateHost || !pkg.manifest.endsWith("package.json")) continue;
    const candidates = [...configPaths(pkg.root)];
    if (!candidates.some((path) => configs.has(path)))
      issues.push("Missing tsconfig.json for " + pkg.manifest);
  }
  if (
    !configs.size &&
    !packages.some((p) => p.manifest.endsWith("package.json")) &&
    paths.some((p) => /\.[cm]?tsx?$/u.test(p))
  )
    issues.push("Missing tsconfig.json");

  return issues;
}
