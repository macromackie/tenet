import { posix } from "node:path";
import { configurationInputs } from "../graph/index.ts";
import type { AttributedImpact, ConfigurationImpact } from "./bindings.ts";
import { Effect } from "effect";
import type { Project, View } from "./project.ts";
import { diff, type Manifest, type Change } from "../snapshot/index.ts";
import { source, nodeChanges, type Delta } from "./targets.ts";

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

type Side = ConfigurationImpact["side"];
type Input = { view: View; path: string };
type ChangeSet = {
  affected: Set<string>;
  dependencies: Set<string>;
  configuration: ConfigurationImpact[];
};
const readsVersion = Effect.fnUntraced(function* ({ view, path, file }: Input & { file: string }) {
  const { value, gaps } = yield* view.graph.typescriptFacts(file);
  if (!value || gaps.length) return true;
  const links = (yield* view.graph.imports(file)).value.filter((e) => e.to === path);
  if (!links.length) return true;
  return links.some((edge) => {
    if (edge.kind !== "static") return true;
    const imports = value.moduleUsage.imports.filter((i) => i.specifier === edge.specifier);
    return (
      !imports.length ||
      imports.some((i) =>
        (i.jsonFields ?? i.names).some((n) => ["version", "*", "default"].includes(n)),
      )
    );
  });
});
function scriptReader({ path, file, text }: { path: string; file: string; text: string }) {
  const local = posix.relative(posix.dirname(file), path);
  if (!text.includes(path) && !text.includes(local)) return false;
  if (
    text
      .split("\n")
      .some((line) => line.includes(posix.basename(path)) && /\bjq\b.*\.version\b/u.test(line))
  )
    return true;
  return /(?:readFile(?:Sync)?|Bun\.file|source)\s*\(/u.test(text) && /\bversion\b/u.test(text);
}
const readers = Effect.fnUntraced(function* ({ view, path }: Input) {
  const hits = new Set<string>();
  for (const file of (yield* view.graph.reverse(path)).value)
    if (yield* readsVersion({ view, path, file })) hits.add(file);

  for (const file of view.snapshot.glob("**/*")) {
    if (!/(?:\.ya?ml|\.sh|\.py|\.[cm]?[jt]sx?)$|(?:^|\/)mise-tasks\//u.test(file)) continue;
    const text = (yield* view.graph.source(file)).value;
    if (text && scriptReader({ path, file, text })) hits.add(file);
  }
  return hits;
});

type Select = Input & { delta: Delta; scope: Set<string> };
const entryConsumers = Effect.fnUntraced(function* ({ view, path }: Input) {
  const pkg = (yield* view.graph.packages(".")).value.find((p) => p.manifest === path);
  const hits = new Set<string>();
  if (!pkg) return hits;
  for (const entry of [...pkg.entries, ...pkg.bin]) if (view.snapshot.file(entry)) hits.add(entry);
  for (const file of view.snapshot.glob("**/*").filter((f) => source.test(f))) {
    const { value } = yield* view.graph.imports(file);
    if (value.some((e) => e.specifier === pkg.id || e.specifier.startsWith(pkg.id + "/")))
      hits.add(file);
  }
  return hits;
});
function broadDependency(names: Set<string> | undefined) {
  return !names?.size || [...names].some((n) => /^(@types\/|typescript$|oxlint$|oxfmt$)/u.test(n));
}
const consumersFor = Effect.fnUntraced(function* ({ view, path, delta, scope: files }: Select) {
  const { kind, names } = delta;
  if (kind === "version") return yield* readers({ view, path });
  let direct = new Set((yield* view.graph.reverse(path)).value);
  if (kind === "verification" && path.endsWith("package.json")) return direct;
  if (["entry-point", "identity"].includes(kind))
    direct = direct.union(yield* entryConsumers({ view, path }));
  if (kind === "entry-point") return direct;
  if (broadDependency(names)) return direct.union(files);
  for (const file of files) {
    const { value, gaps } = yield* view.graph.imports(file);
    if (
      gaps.length ||
      value.some((e) =>
        [...(names ?? [])].some((n) => e.specifier === n || e.specifier.startsWith(n + "/")),
      )
    )
      direct.add(file);
  }
  return direct;
});

type Context = { project: Project; side: Side; result: ChangeSet };
const configure = Effect.fnUntraced(function* ({
  project,
  side,
  result,
  ordinary,
}: Context & { ordinary: Set<string> }) {
  const view = project[side];
  const settings = yield* configurationInputs(view.snapshot);
  const roots = new Set(ordinary);
  for (const path of ordinary) {
    const setting = settings.get(path);
    if (!setting) continue;
    const node = /^(package\.json|bun\.lock)$/u.test(posix.basename(path));
    const deltas: Delta[] = node
      ? yield* nodeChanges({ project, path })
      : [{ kind: setting.kind, reason: "Changed " + posix.basename(path) }];
    if (deltas.every((d) => d.kind === "version")) roots.delete(path);
    for (const delta of deltas) {
      const { kind, reason } = delta;
      const consumers = sorted(
        yield* consumersFor({ view, path, delta, scope: setting.consumers }),
      );
      const root = posix.dirname(path);
      const widened: ConfigurationImpact["widened"] =
        kind !== "unresolved"
          ? null
          : root === "."
            ? { scope: "repo", root: "" }
            : { scope: "package", root };
      result.configuration.push({ side, path, kind, reason, consumers, widened });
      for (const file of consumers) roots.add(file);
    }
  }
  return roots;
});

const importsOf = Effect.fnUntraced(function* ({ view, path }: Input) {
  const targets = new Set<string>();
  if (view.snapshot.projectedFile(path) && source.test(path)) {
    for (const edge of (yield* view.graph.imports(path)).value) if (edge.to) targets.add(edge.to);
  }
  return targets;
});

// A newly reachable behavior needs review. A preexisting import supplies evidence only.
const newRoutes = Effect.fnUntraced(function* ({
  project,
  side,
  ordinary,
}: Omit<Context, "result"> & { ordinary: Set<string> }) {
  const targets = new Set<string>();
  const view = project[side];
  const other = project[side === "head" ? "base" : "head"];
  for (const path of ordinary) {
    const before = yield* importsOf({ view: other, path });
    for (const file of yield* importsOf({ view, path })) if (!before.has(file)) targets.add(file);
  }
  for (const path of targets)
    for (const file of yield* importsOf({ view, path })) targets.add(file);
  return targets;
});

type Expansion = Context & { ordinary: Set<string>; generated: Set<string> };
const expand = Effect.fnUntraced(function* (input: Expansion) {
  const { project, side, generated, result } = input;
  const view = project[side];
  const roots = yield* configure(input);
  for (const path of yield* newRoutes(input)) result.affected.add(path);
  for (const path of generated) {
    if (view.snapshot.manifest.members.some((m) => m.lane === "generated" && m.path === path))
      roots.add(path);
  }
  if (!roots.size) return;
  const { value, issues } = yield* view.graph.closure(sorted(roots), "impact");
  for (const path of [...roots, ...value.callers, ...value.implementations])
    result.affected.add(path);
  for (const path of [...value.imports, ...value.candidates, ...value.configs])
    result.dependencies.add(path);
  if (value.widened === "repo") {
    const consumers = sorted(view.snapshot.glob("**/*").filter((p) => source.test(p)));
    for (const path of consumers) result.affected.add(path);
    for (const item of issues.filter((i) => i.kind !== "generated_input")) {
      result.configuration.push({
        path: item.path,
        side,
        kind: "unresolved",
        reason: item.detail,
        consumers,
        widened: { scope: "repo", root: "" },
      });
    }
  }
});

export const impact = Effect.fn("tenet.contracts.impact")(function* (
  project: Project,
  scope: "all" | "changed",
  previous?: Manifest,
) {
  const { ordinary } = roots(project.revision.changes);
  const head = project.head.snapshot.manifest;
  const generated = previous ? roots(diff(previous, head)).generated : new Set<string>();
  const full = scope === "all" || project.comparisonGaps.length > 0;
  const result: ChangeSet = {
    affected: new Set(ordinary),
    configuration: [],
    dependencies: new Set(generated),
  };
  for (const side of ["base", "head"] as const) {
    if (full) for (const path of project[side].snapshot.glob("**/*")) result.affected.add(path);
    else if (ordinary.size || generated.size)
      yield* expand({ project, side, result, ordinary, generated });
  }
  const { affected: paths, configuration, dependencies } = result;
  const attribution: AttributedImpact = {
    schema: "tenet.impact/1",
    affected: sorted(paths),
    dependencies: sorted(dependencies),
    configuration,
  };
  const removed = [...ordinary].filter((path) => !project.head.snapshot.file(path));
  return {
    full,
    empty: !full && !ordinary.size && !generated.size,
    paths,
    ordinary,
    consumers: paths.union(generated),
    removed,
    generated: sorted(generated),
    attribution,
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
  const triggers = policy.filter((path) => change.paths.has(path));
  if (force || triggers.length) return sorted([...paths, ...triggers]);
  const inputs = new Set(paths.filter((path) => change.paths.has(path)));
  for (const { path, consumers } of change.attribution.configuration)
    if (consumers.some((file) => inputs.has(file))) inputs.add(path);
  if (compiler && paths.length) for (const path of change.generated) inputs.add(path);
  return sorted(inputs);
}
