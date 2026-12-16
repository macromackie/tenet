import { Effect } from "effect";
import type { Project, View } from "./project.ts";
import { diff, type Manifest, type Change } from "../snapshot/index.ts";
import { source } from "./targets.ts";

export function sorted(values: Iterable<string>) {
  return [...new Set(values)].sort();
}

function roots(changes: readonly Change[]) {
  const ordinary = new Set<string>(),
    generated = new Set<string>();
  for (const { before, after } of changes) {
    for (const member of [before, after]) {
      if (!member) continue;
      if (member.lane === "ordinary") ordinary.add(member.path);
      else generated.add(member.path);
    }
  }
  return { ordinary, generated };
}

const config =
  /(?:^|\/)(?:tenet\.toml|\.gitattributes|package\.json|(?:ts|js)config[^/]*\.json|Cargo\.toml|pyproject\.toml|[^/]*\.lockb?|[^/]*-lock\.(?:yaml|json))$/u;

const importers = Effect.fnUntraced(function* (view: View, aux: Set<string>) {
  const result: string[] = [];
  if (!aux.size) return result;
  for (const path of view.snapshot.glob("**/*")) {
    if (!source.test(path)) continue;
    const edges = yield* view.graph.imports(path);
    if (edges.value.some((e) => (e.to && aux.has(e.to)) || e.candidates?.some((p) => aux.has(p))))
      result.push(path);
  }
  return result;
});

const expand = Effect.fnUntraced(function* (
  view: View,
  paths: Set<string>,
  aux: Set<string>,
  settings: Set<string>,
  consumers: Set<string>,
) {
  const all = view.snapshot.glob("**/*");
  const start = [...paths, ...(yield* importers(view, aux))];
  const result = new Set<string>(start);
  if (!start.length) return result;
  const { value } = yield* view.graph.closure(sorted(start), "impact");
  for (const path of [...start, ...value.callers, ...value.implementations]) consumers.add(path);
  for (const path of value.configs.filter((p) => paths.has(p))) settings.add(path);
  for (const group of [value.imports, value.callers, value.implementations, value.candidates])
    for (const path of group) result.add(path);
  if (value.widened === "repo")
    for (const path of all)
      if (source.test(path)) {
        result.add(path);
        consumers.add(path);
      }
  return result;
});

export const impact = Effect.fn("tenet.contracts.impact")(function* (
  project: Project,
  scope: "all" | "changed",
  previous?: Manifest,
) {
  const { ordinary } = roots(project.revision.changes);
  const head = project.head.snapshot.manifest;
  const generated = previous ? roots(diff(previous, head)).generated : new Set<string>();
  const paths = new Set(ordinary);
  const consumers = new Set([...ordinary, ...generated]);
  const settings = new Set(
    [...ordinary].filter((path) => config.test(path) || path.endsWith(".contracts/decisions.yaml")),
  );
  const full = scope === "all" || project.comparisonGaps.length > 0;
  for (const view of [project.base, project.head]) {
    if (full) {
      for (const path of view.snapshot.glob("**/*")) paths.add(path);
      continue;
    }
    const auxiliary = view.snapshot.manifest.members.filter(
      (m) => m.lane === "generated" && generated.has(m.path),
    );
    const inputs = new Set(auxiliary.map((m) => m.path));
    for (const path of yield* expand(view, ordinary, inputs, settings, consumers)) paths.add(path);
  }
  const removed = [...ordinary].filter((path) => !project.head.snapshot.file(path));
  return {
    full,
    empty: !full && !ordinary.size && !generated.size,
    paths,
    ordinary,
    consumers,
    settings: sorted(settings),
    removed,
    generated: sorted(generated),
  };
});
export type Impact = Effect.Success<ReturnType<typeof impact>>;
export function affected(
  change: Impact,
  paths: readonly string[],
  policy: readonly string[],
  force: boolean,
  compiler = false,
) {
  if (change.full) return sorted(paths);
  const inputs = paths.filter((path) => change.paths.has(path));
  const triggers = policy.filter((path) => change.paths.has(path));
  if (force || triggers.length || change.settings.length || (compiler && change.generated.length)) {
    return sorted([
      ...paths,
      ...triggers,
      ...change.settings,
      ...(compiler ? change.generated : []),
    ]);
  }
  return inputs;
}
