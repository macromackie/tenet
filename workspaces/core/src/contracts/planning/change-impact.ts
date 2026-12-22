import { configure, type ExportPlan } from "./configuration-impact.ts";
import { changedExports } from "../../graph/index.ts";
import type { AttributedImpact, ConfigurationImpact, Side } from "./plan-schema.ts";
import { Effect } from "effect";
import type { Project, View } from "../policy/project-view.ts";
import { diff, type Manifest, type Change } from "../../snapshot/index.ts";
import { source, javascript } from "../policy/source-kinds.ts";

export function sorted(values: Iterable<string>) {
  return [...new Set(values)].sort();
}

function roots(changes: readonly Change[]) {
  const ordinary = new Set<string>();
  const generated = new Set<string>();
  for (const { before, after } of changes) {
    for (const member of [before, after]) {
      if (!member) continue;
      if (member.lane === "ordinary") ordinary.add(member.path);
      else generated.add(member.path);
    }
  }
  return { ordinary, generated };
}

type Input = { view: View; path: string };
type ChangeSet = {
  affected: Set<string>;
  dependencies: Set<string>;
  configuration: ConfigurationImpact[];
};

type Context = { project: Project; side: Side; result: ChangeSet };
const fileExportDiff = Effect.fnUntraced(function* (project: Project, path: string) {
  if (!javascript.test(path)) return null;
  const before = project.base.snapshot.file(path);
  const after = project.head.snapshot.file(path);
  if (!before || !after || before.mode !== after.mode || before.mode === "symlink") return null;
  const base = (yield* project.base.graph.source(path)).value;
  const head = (yield* project.head.graph.source(path)).value;
  if (base === null || head === null) return null;
  return yield* changedExports({ path, base, head });
});
const exportChanges = Effect.fnUntraced(function* (
  project: Project,
  ordinary: ReadonlySet<string>,
  skip: boolean,
) {
  const commentOnly = new Set<string>();
  const symbols = new Map<string, ReadonlySet<string>>();
  if (skip) return { commentOnly, symbols };
  for (const path of ordinary) {
    const delta = yield* fileExportDiff(project, path);
    if (delta?.kind === "none") commentOnly.add(path);
    else if (delta?.kind === "symbols") symbols.set(path, delta.names);
  }
  return { commentOnly, symbols };
});

const importsOf = Effect.fnUntraced(function* ({ view, path }: Input) {
  const targets = new Set<string>();
  if (view.snapshot.projectedFile(path) && source.test(path)) {
    for (const edge of (yield* view.graph.imports(path)).value) if (edge.to) targets.add(edge.to);
  }
  return targets;
});

// The graph closure records transitive imports as evidence. Only the changed edge adds a subject.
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
  return targets;
});

type Expansion = Context & { ordinary: Set<string>; generated: Set<string>; exports: ExportPlan };

function* generatedInputs(manifest: Manifest, generated: ReadonlySet<string>) {
  for (const path of generated) {
    const present = manifest.members.some(
      (member) => member.lane === "generated" && member.path === path,
    );
    if (present) yield path;
  }
}

const expand = Effect.fnUntraced(function* (input: Expansion) {
  const { project, side, generated, result } = input;
  const view = project[side];
  const { roots, symbols, configuration } = yield* configure(input);
  for (const change of configuration) result.configuration.push(change);
  for (const path of yield* newRoutes(input)) result.affected.add(path);
  for (const path of generatedInputs(view.snapshot.manifest, generated)) {
    roots.add(path);
    symbols.delete(path);
  }
  if (!roots.size) return;
  const { value, issues } = yield* view.graph.closure(sorted(roots), "impact", symbols);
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
  const exports = yield* exportChanges(project, ordinary, full);
  for (const side of ["base", "head"] as const) {
    if (full) for (const path of project[side].snapshot.glob("**/*")) result.affected.add(path);
    else if (ordinary.size || generated.size)
      yield* expand({ project, side, result, ordinary, generated, exports });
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
