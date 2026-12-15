import { Effect, Schema } from "effect";
import type { QueryRuntime } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { FileFacts, LocalMetrics, ImportEdge } from "./decode.ts";
import type { Graph, Resolution, GraphIssue } from "./index.ts";
import { parseIssues, grouped } from "./issues.ts";
import { parseFile } from "./parse.ts";
import { register } from "./query.ts";
import { resolveImports } from "./resolve.ts";
import { assigned, roleQuery } from "./role-assignment.ts";
import { crateIndex, rustModules } from "./rust-modules.ts";

function local(issues: readonly GraphIssue[] = []) {
  return grouped(issues.filter((i) => i.kind === "parse"));
}

function metrics({ value, issues }: Resolution<typeof FileFacts.Type | null>) {
  const gaps = local(issues);
  if (!value) return { value: null, ...gaps };
  const { path, lines, symbols, complexity } = value;
  return { value: { path, lines, symbols, complexity }, ...gaps };
}

export const syntaxQueries = Effect.fnUntraced(function* (
  view: Snapshot,
  rt: QueryRuntime,
  owner: Graph["owner"],
  packages: Graph["packages"],
) {
  const file = view.file.input;
  const syntax = yield* register(
    rt,
    "syntax",
    file,
    Schema.NullOr(FileFacts),
    function* (read, path) {
      const parsed = yield* parseFile(view, read, path);
      if (!parsed.value) return { value: null, ...grouped(parseIssues(path, parsed.gaps)) };
      return { value: parsed.value, ...grouped(parsed.issues) };
    },
  );
  const measurements = yield* register(
    rt,
    "metrics",
    file,
    Schema.NullOr(LocalMetrics),
    function* (read, path) {
      return metrics(yield* read.get(syntax, path));
    },
  );
  const { imports, role } = yield* importQueries(view, rt, owner, packages, syntax);
  const { facts, linked } = yield* factQueries(view, rt, syntax, imports, role);
  return { metrics: measurements, role, facts, linked, imports };
});

const importQueries = Effect.fnUntraced(function* (
  view: Snapshot,
  rt: QueryRuntime,
  owner: Graph["owner"],
  packages: Graph["packages"],
  syntax: Graph["facts"],
) {
  const file = view.file.input;
  const rust = yield* rustModules(view, rt, syntax, packages);
  const role = yield* roleQuery(view, rt, rust, owner);
  const imports = yield* register(
    rt,
    "imports",
    file,
    Schema.Array(ImportEdge),
    function* (read, path) {
      const { value, issues = [] } = yield* read.get(syntax, path);
      if (!value) return { value: [], ...grouped(issues) };
      const index = value.language === "rust" ? yield* crateIndex(read, path, owner, rust) : [];
      const assignment = yield* read.get(role, path);
      return yield* resolveImports(
        { view, read, owner, packages },
        value,
        issues,
        assignment.value,
        index,
        role,
      );
    },
  );
  return { imports, role };
});

const factQueries = Effect.fnUntraced(function* (
  view: Snapshot,
  rt: QueryRuntime,
  syntax: Graph["facts"],
  imports: Graph["imports"],
  role: Graph["role"],
) {
  const file = view.file.input;
  // Inventory needs declaration spans and edge identities even when a target cannot be linked.
  const facts = yield* register(
    rt,
    "facts",
    file,
    Schema.NullOr(FileFacts),
    function* (read, path) {
      const { value, issues } = yield* read.get(syntax, path);
      if (!value) return { value: null, ...local(issues) };
      const assignment = (yield* read.get(role, path)).value;
      const symbols = value.symbols.map((symbol) => assigned(symbol, assignment));
      return { value: { ...value, role: assignment, symbols }, ...local(issues) };
    },
  );
  const linked = yield* register(
    rt,
    "linked",
    file,
    Schema.NullOr(FileFacts),
    function* (read, path) {
      const parsed = yield* read.get(facts, path);
      if (!parsed.value) return parsed;
      const { value: edges, ...coverage } = yield* read.get(imports, path);
      return { value: { ...parsed.value, imports: edges }, ...coverage };
    },
  );
  return { facts, linked };
});
