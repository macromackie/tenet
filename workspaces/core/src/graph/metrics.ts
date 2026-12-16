import { Schema } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { FileFacts, LocalMetrics, ImportEdge } from "./decode.ts";
import type { Graph, GraphIssue } from "./model.ts";
import { parseIssues, grouped } from "./issues.ts";
import type { ParseFile } from "./parse.ts";
import { lookup } from "./cache.ts";
import { resolveImports } from "./resolve.ts";
import { assigned, roleQuery } from "./role-assignment.ts";
import { crateIndex, rustModules } from "./rust-modules.ts";

function local(issues: readonly GraphIssue[]) {
  return grouped(issues.filter((i) => i.kind === "parse"));
}
export function syntaxQueries(
  view: Snapshot,
  parse: ParseFile,
  owner: Graph["owner"],
  packages: Graph["packages"],
) {
  const complete = new Set<string>();
  const syntax = lookup("syntax", Schema.NullOr(FileFacts), function* (path) {
    const parsed = yield* parse(path);
    if (!parsed.value) return { value: null, ...grouped(parseIssues(path, parsed.gaps)) };
    complete.add(path);
    return { value: parsed.value, ...grouped(parsed.issues) };
  });
  const metrics = lookup("metrics", Schema.NullOr(LocalMetrics), function* (path) {
    if (!view.file(path) && view.projectedFile(path)) return { value: null, gaps: [] };
    const parsed = complete.has(path) ? yield* syntax(path) : yield* parse(path, true);
    const { value } = parsed;
    const issues = "issues" in parsed ? parsed.issues : parseIssues(path, parsed.gaps);
    if (!value) return { value: null, ...local(issues) };
    const { lines, symbols, complexity } = value;
    return { value: { path, lines, symbols, complexity }, ...local(issues) };
  });
  const rust = rustModules(view, syntax, packages);
  const role = roleQuery(view, rust, owner);
  const imports = lookup("imports", Schema.Array(ImportEdge), function* (path) {
    const { value, issues } = yield* syntax(path);
    if (!value) return { value: [], ...grouped(issues) };
    const index = value.language === "rust" ? yield* crateIndex(path, owner, rust) : [];
    const assignment = yield* role(path);
    return yield* resolveImports(
      { view, owner, packages },
      value,
      issues,
      assignment.value,
      index,
      role,
    );
  });
  return { metrics, role, imports, ...factQueries(syntax, role, imports) };
}

function factQueries(syntax: Graph["facts"], role: Graph["role"], imports: Graph["imports"]) {
  const facts = lookup("facts", Schema.NullOr(FileFacts), function* (path) {
    const { value, issues } = yield* syntax(path);
    if (!value) return { value: null, ...local(issues) };
    const assignment = (yield* role(path)).value;
    const symbols = value.symbols.map((symbol) => assigned(symbol, assignment));
    return { value: { ...value, role: assignment, symbols }, ...local(issues) };
  });
  const linked = lookup("linked", Schema.NullOr(FileFacts), function* (path) {
    const parsed = yield* facts(path);
    if (!parsed.value) return parsed;
    const { value: edges, ...coverage } = yield* imports(path);
    return { value: { ...parsed.value, imports: edges }, ...coverage };
  });
  return { facts, linked };
}
