import { Effect } from "effect";
import { resolveTsConfig, type ImportEdge } from "../../graph/index.ts";
import type { Analysis } from "../../contracts/index.ts";
import { type Inspection, under } from "../inspection.ts";

export const configProblems = Effect.fnUntraced(function* (
  { snapshot, read }: Pick<Analysis, "snapshot" | "read">,
  path: string,
) {
  const { compilerOptions, sources, gaps } = yield* resolveTsConfig(snapshot, read, path);
  const problems: string[] = [];
  for (const key of ["strict", "noUncheckedIndexedAccess"] as const) {
    if (compilerOptions[key] === true) continue;
    const origin = sources[key];
    if (gaps.length && origin !== path) continue;
    const provenance = origin && origin !== path ? " (disabled in " + origin + ")" : "";
    problems.push("Enable " + key + " in " + path + provenance);
  }
  return { problems, gaps, sources };
});

export function* configPaths(root: string) {
  const parts = root === "." ? [] : root.split("/");
  while (true) {
    yield under(parts.join("/"), "tsconfig.json");
    if (!parts.pop()) break;
  }
}

export const strictConfig = Effect.fn("tenet.packs.strictConfig")(function* (check: Inspection) {
  const { read, snapshot, graph } = check.ctx;
  if (/(?:^|\/)(?:Cargo|pyproject)\.toml$/u.test(check.item.subject)) return;
  const risk = "Unchecked values can bypass the type checker.";
  for (const path of configPaths(check.path)) {
    if (!(yield* read.get(snapshot.exists, path))) continue;
    const result = yield* configProblems(check.ctx, path);
    check.support.config = path;
    check.support.sources = result.sources;
    for (const gap of result.gaps) check.gaps.add(gap);
    for (const problem of result.problems) check.fail(path, problem, risk);
    return;
  }
  const pkg = check.resolved(yield* read.get(graph.owner, check.item.subject));
  if (pkg?.isPrivateHost) return;
  const missing = under(check.path, "tsconfig.json");
  check.fail(missing, "Missing " + missing, risk);
});

function named(facts: { symbols: readonly { exported: boolean }[] }, exports: ImportEdge[]) {
  return exports.length || facts.symbols.some((s) => s.exported);
}

const risk = "Consumers could depend on implementation details.";

export const explicitExports = Effect.fn("tenet.packs.explicitExports")(function* (
  check: Inspection,
) {
  const {
    path,
    ctx: { read, graph },
  } = check;
  if (!/\.(?:[cm]?ts|tsx)$/u.test(path)) return;
  const facts = check.resolved(yield* read.get(graph.facts, path));
  if (!facts) return;
  const owner = check.resolved(yield* read.get(graph.owner, path));
  const entry = owner?.entries.includes(path) || /(?:^|\/)index\.[cm]?tsx?$/u.test(path);
  const exports = yield* reexports(check, facts.imports);

  if (entry && !named(facts, exports)) check.fail(path, "Entry point has no named exports", risk);
  if (exports.length === 0) return;
  for (const edge of exports) if (edge.issue) check.issue(edge.issue);
  return yield* wildcards(check, exports, entry);
});

const reexports = Effect.fnUntraced(function* (check: Inspection, imports: readonly ImportEdge[]) {
  const reexport = (edge: ImportEdge) => edge.kind === "reexport";
  if (!imports.some(reexport)) return [];
  const { graph, read } = check.ctx;
  return (yield* read.get(graph.imports, check.path)).value.filter(reexport);
});

const wildcards = Effect.fn("tenet.packs.wildcards")(function* (
  check: Inspection,
  exports: ImportEdge[],
  entry: boolean,
) {
  const { path } = check;
  const lines = (yield* check.text(path))?.split(/\r?\n/u);
  if (!lines) return;
  const dir = path.slice(0, path.lastIndexOf("/") + 1);
  for (const edge of exports) {
    if (!entry && edge.to?.startsWith(dir) && edge.specifier.startsWith("./")) continue;
    const statement = lines
      .slice(edge.line - 1)
      .join("\n")
      .slice(edge.column - 1);
    if (/^export\s*(?:type\s*)?\*/u.test(statement.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, " ")))
      check.fail(edge, "Wildcard export from " + edge.specifier, risk);
  }
});
