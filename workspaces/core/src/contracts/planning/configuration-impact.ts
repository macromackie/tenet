import { Effect } from "effect";
import { posix } from "node:path";
import { configurationInputs } from "../../graph/index.ts";
import type { Side, ConfigurationImpact } from "./plan-schema.ts";
import type { Project, View } from "../policy/project-view.ts";
import { source } from "../policy/source-kinds.ts";
import { nodeChanges, type Delta } from "./node-changes.ts";

type Input = { view: View; path: string };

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

export type ExportPlan = {
  readonly commentOnly: ReadonlySet<string>;
  readonly symbols: ReadonlyMap<string, ReadonlySet<string>>;
};

function widening(path: string, kind: Delta["kind"]): ConfigurationImpact["widened"] {
  if (kind !== "unresolved") return null;
  const root = posix.dirname(path);
  if (root === ".") return { scope: "repo", root: "" };
  return { scope: "package", root };
}

type ConfigurationInput = {
  project: Project;
  side: Side;
  ordinary: ReadonlySet<string>;
  exports: ExportPlan;
};

export const configure = Effect.fnUntraced(function* ({
  project,
  side,
  ordinary,
  exports,
}: ConfigurationInput) {
  const view = project[side];
  const configuration: ConfigurationImpact[] = [];
  const settings = yield* configurationInputs(view.snapshot);
  const roots = new Set(ordinary);
  for (const path of exports.commentOnly) roots.delete(path);
  const symbols = new Map(exports.symbols);
  for (const path of ordinary) {
    const setting = settings.get(path);
    if (!setting) continue;
    const filename = posix.basename(path);
    let deltas: Delta[];
    if (filename === "package.json" || filename === "bun.lock") {
      deltas = yield* nodeChanges({ project, path });
    } else {
      deltas = [{ kind: setting.kind, reason: "Changed " + filename }];
    }
    if (deltas.every((d) => d.kind === "version")) roots.delete(path);
    for (const delta of deltas) {
      const { kind, reason } = delta;
      const matches = yield* consumersFor({ view, path, delta, scope: setting.consumers });
      const consumers = [...matches].sort();
      const widened = widening(path, kind);
      configuration.push({ side, path, kind, reason, consumers, widened });
      for (const file of consumers) {
        roots.add(file);
        symbols.delete(file);
      }
    }
  }
  return { roots, symbols, configuration };
});
