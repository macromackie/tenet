import { Effect, Schema } from "effect";
import {
  canonicalPath,
  Digest,
  fingerprint,
  type Json,
  type Snapshot,
} from "../../snapshot/index.ts";
import { ImportEdge } from "../syntax/file-schema.ts";
import type { Probes } from "./resolver-context.ts";
import { resolutionSchema, type FileQueries } from "./file-queries.ts";
import type { ParseFile } from "./parser.ts";
import { freeze } from "./summaries.ts";
import { memo } from "./parse-cache.ts";
import { resolveTsConfig } from "./tsconfig.ts";

const resolverFile =
  /(?:^|\/)(?:package\.json|\.gitattributes|tenet\.toml|Cargo\.toml|pyproject\.toml)$/u;
const environment = Effect.fnUntraced(function* (
  view: Snapshot,
  packages: FileQueries["packages"],
) {
  const common: Json[] = [];
  const rust: Json[] = [];
  for (const { path, lane, entry } of view.manifest.members) {
    if (entry?.mode === "symlink" || resolverFile.test(path)) common.push([path, lane, entry]);
    if (path.endsWith(".rs")) rust.push([path, lane, entry]);
  }
  // Resolve inheritance again, including missing parents and higher priority config candidates.
  for (const path of view.glob("**/tsconfig.json")) {
    const config = yield* resolveTsConfig(view, path);
    const inputs = (config.inputs ?? []).map((input) => [input, view.file(input)]);
    common.push([path, view.file(path), inputs, config.gaps]);
  }
  const workspace = yield* packages(".");
  common.push(workspace.issues.map((issue) => issue.id));
  return { common: fingerprint(common), rust: fingerprint(rust) };
});

const paths = Schema.Array(Schema.String);
export const Observations = Schema.Struct({
  declared: paths,
  directories: Schema.Array(Schema.Tuple([Schema.String, Schema.Boolean])),
  contents: Schema.Array(Schema.Tuple([Schema.String, Schema.NullOr(Digest)])),
});
type Observations = typeof Observations.Type;
const Imports = Schema.Struct({
  ...resolutionSchema(Schema.Array(ImportEdge)).fields,
  observations: Observations,
});

// Base, declared-but-absent and generated inputs can coexist for the same importer.
const Variants = Schema.NonEmptyArray(Imports);
const variantsByRun = new WeakMap<object, Map<string, typeof Variants.Type>>();

function inputs(view: Snapshot) {
  const declared = new Set(
    view.manifest.members.filter((m) => m.lane === "generated" && !m.entry).map((m) => m.path),
  );
  const exists = (path: string) => Boolean(view.file(path) || view.list(path).length);
  const hash = (path: string) => view.projectedFile(path)?.hash ?? null;
  function capture(edges: readonly ImportEdge[], probes: Probes): Observations {
    const generated = new Set<string>();
    const data = new Set(probes.roles);
    for (const edge of edges) {
      if (edge.to?.endsWith(".json")) data.add(edge.to);
      for (const path of edge.candidates ?? []) if (declared.has(path)) generated.add(path);
    }
    return {
      declared: [...generated],
      directories: probes.directories.map((path) => [path, exists(path)]),
      contents: [...data].map((path) => [path, hash(path)]),
    };
  }
  function valid(facts: Observations, targets: Iterable<string>, missing: Iterable<string>) {
    for (const path of targets) if (!view.projectedFile(path)) return false;
    for (const path of missing) {
      if (view.projectedFile(path) || declared.has(path) !== facts.declared.includes(path))
        return false;
    }
    return (
      facts.directories.every(([path, prior]) => exists(path) === prior) &&
      facts.contents.every(([path, prior]) => hash(path) === prior)
    );
  }
  const matches = (item: typeof Imports.Type) =>
    valid(
      item.observations,
      item.value.flatMap((e) => e.to ?? []),
      item.value.flatMap((e) => e.candidates ?? []),
    );
  return { capture, valid, matches };
}

export function importCache(view: Snapshot, parse: ParseFile, packages: FileQueries["packages"]) {
  const { capture, valid, matches } = inputs(view);
  const observations = new Map<string, Observations>();
  const probes = new Map<string, Probes>();
  const reconcile = parse.summaries?.reconcile;
  const scope = memo(() =>
    environment(view, packages).pipe(
      Effect.orElseSucceed(() => ({ common: view.id, rust: view.id })),
    ),
  );
  const record = (path: string) =>
    probes.getOrInsertComputed(path, () => ({ directories: [], roles: [] }));
  function cached(query: FileQueries["imports"]) {
    if (!reconcile) return query;
    const resident = variantsByRun.getOrInsertComputed(reconcile, () => new Map());
    return memo(
      Effect.fnUntraced(function* (path: string) {
        const entry = view.projectedFile(path);
        if (!entry || canonicalPath(view, path) !== path) return yield* query(path);
        const { common, rust } = yield* scope(".");
        const key = [common, path.endsWith(".rs") ? rust : null, entry, Boolean(view.file(path))];
        let hit: typeof Imports.Type | undefined;
        const variants = yield* reconcile(
          "imports",
          path,
          key,
          Variants,
          Effect.fnUntraced(function* (prior) {
            hit = prior?.find(matches);
            if (prior && hit) return prior;
            const next = yield* query(path);
            const current = { ...next, observations: capture(next.value, record(path)) };
            return [current, ...(prior?.slice(0, 2) ?? [])] as const;
          }),
          resident,
        );
        const result = hit ?? variants[0];
        observations.set(path, result.observations);
        const { value, gaps, issues, warnings } = result;
        const links = { value, issues, gaps, warnings };
        freeze(links);
        return links;
      }),
    );
  }
  return { cached, record, observations, valid, scope, reconcile };
}
export type ImportCache = ReturnType<typeof importCache>;
