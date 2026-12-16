import { posix } from "node:path";
import { Effect, Schema } from "effect";

import { resolveTsConfig, type ResolvedTsConfig } from "../../graph/index.ts";
import { type Inspection, under } from "../inspection.ts";
import { productionFiles } from "./production.ts";

const strings = Schema.is(Schema.Array(Schema.String));

function references(config: ResolvedTsConfig) {
  const { compilerOptions, sources } = config;
  const roots = strings(compilerOptions.typeRoots) ? compilerOptions.typeRoots : [];
  const paths = new Set<string>();
  const fields: [string, readonly string[] | undefined][] = [
    ["types", compilerOptions.types],
    ["typeRoots", roots],
    ["files", config.files],
    ["include", config.include],
  ];
  for (const [key, values] of fields) {
    const origin = sources[key];
    if (!origin || !values) continue;
    for (const value of values) paths.add(posix.join(posix.dirname(origin), value));
  }
  return paths;
}

const configPaths = Effect.fnUntraced(function* (check: Inspection, files: readonly string[]) {
  const { snapshot } = check.ctx;
  const paths = new Set<string>();
  for (const path of files) {
    if (!/(?:^|\/)tsconfig[^/]*\.json$/u.test(path)) continue;
    const config = yield* resolveTsConfig(snapshot, path);
    for (const gap of config.gaps) check.gaps.add(gap);
    for (const reference of references(config)) paths.add(reference);
  }
  return [...paths].flatMap(directoryPatterns);
});

function directoryPatterns(reference: string) {
  const dirs: Bun.Glob[] = [];
  const parts = reference.split("/");
  for (const [index, name] of parts.entries()) {
    if (["utils", "common", "shared", "types"].includes(name))
      dirs.push(new Bun.Glob(parts.slice(0, index + 1).join("/") + "/"));
  }
  return dirs;
}

function directory(path: string, roots: readonly string[]) {
  const root = roots.find((prefix) => path.startsWith(prefix)) ?? "";
  const relative = path.slice(root.length);
  const match = /(?:^|\/)(?:utils|common|shared|types)\//u.exec(relative);
  if (match) return root + relative.slice(0, match.index + match[0].length);
  return undefined;
}

function helpers(files: readonly string[], topologyRoots: readonly string[]) {
  const packages = files.filter((path) =>
    /(?:^|\/)(?:package\.json|Cargo\.toml|pyproject\.toml)$/u.test(path),
  );
  const roots = [...packages.map((p) => posix.dirname(p)), ...topologyRoots]
    .map((root) => under(root, ""))
    .sort((a, b) => b.length - a.length);
  const candidates = new Map<string, string>();
  for (const path of files) {
    const dir = directory(path, roots);
    if (dir) candidates.set(path, dir);
  }
  return { candidates, packages };
}

export const orphans = Effect.fn("tenet.tools.orphans")(function* (check: Inspection) {
  const { policy, snapshot } = check.ctx;
  const files = snapshot.glob("**/*");
  const { candidates, packages } = helpers(files, policy.topology?.roots ?? []);
  if (!candidates.size) return;
  const configured = yield* configPaths(check, files);
  const seen = new Set<string>();
  for (const path of yield* productionFiles(check, [...candidates.keys()])) {
    const dir = candidates.get(path);
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    if (packages.some((p) => p.startsWith(dir))) continue;
    if (configured.some((pattern) => pattern.match(dir))) continue;
    check.fail(
      path,
      "Unowned directory " + dir,
      "Shared helpers obscure which module owns the behavior.",
    );
  }
});
