import { Effect, Schema } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { grouped, type GraphError } from "./errors.ts";
import { discover, packageOwner } from "./packages.ts";
import { parser, syntaxQueries, type ParseFile } from "./parse.ts";
import { lookup, makeParseCache, type ParseCache } from "./cache.ts";
import { typescriptQuery } from "./typescript-facts.ts";
import { contents, within } from "./source.ts";
import { adjacency, Adjacency, incoming, componentsOf } from "./components.ts";
import { symbolQueries } from "./symbols.ts";
import { lifecycleQuery } from "./lifecycle.ts";
import { cohesion } from "./cohesion.ts";
import { automationQueries } from "./automation-facts.ts";
import { closure } from "./closure.ts";
import type { Graph } from "./model.ts";
import { dataMethod } from "./resolve.ts";
import { Operations, typescriptOperations } from "./operations.ts";
import { deferredQuery } from "./deferred-query.ts";
import { dispatchKeys } from "./dispatch-keys.ts";
import { primitiveScope } from "./primitive-flow.ts";
import { link } from "./link.ts";
import { pythonOperations } from "./python.ts";
import { rustOperations } from "./rust.ts";

import * as D from "./decode.ts";

export { nodeMetadata } from "./metadata.ts";
export { configurationInputs } from "./closure.ts";
export { TypeScriptFacts } from "./typescript-schema.ts";
export { rustCode } from "./rust-macros.ts";
export { stronglyConnected } from "./components.ts";
export { extractorVersion } from "./summaries.ts";
export { publicEntry } from "./javascript.ts";
export { diagnostic, type GraphError } from "./errors.ts";
export { packageOwner, packageMatches } from "./packages.ts";
export { OperationProfile } from "./lifecycle.ts";
export type { TestFact } from "./test-facts.ts";
export {
  Execution,
  executable,
  js,
  manifest,
  register,
  verification,
  workflowPath,
  entry,
  resolveCommand,
} from "./automation.ts";
export { miseFiles, configRoot, fileTask } from "./mise-discovery.ts";
export { matches, task, type Command } from "./commands.ts";
export { configured, discovered, runnerConfig, type Selection } from "./test-selection.ts";
export { environmentFacts, type ConfigurationFact } from "./configuration.ts";
export { type OwnershipFact } from "./ownership.ts";
export { compilerIncludes, resolveTsConfig, type ResolvedTsConfig } from "./tsconfig.ts";
export { Boundary } from "./model.ts";
export type {
  GraphIssue,
  Graph,
  Resolution,
  LocalMetrics,
  RoleAssignment,
  EdgeUsage,
  FileFacts,
  FileOperations,
  OperationRef,
  ExportOrigin,
  Span,
  SymbolRef,
  ImportEdge,
  PackageNode,
} from "./model.ts";
export { makeParseCache, type ParseCache };
export {
  roleAssignment,
  readGeneratedPatterns,
  detectLanguageManifests,
  type FileRole,
} from "./roles.ts";

export const createGraph = Effect.fn("tenet.graph.createGraph")(function* (
  view: Snapshot,
  cache: ParseCache,
): Effect.fn.Return<Graph, GraphError> {
  yield* Effect.annotateCurrentSpan({ snapshot: view.id });
  const parse = parser(view, cache);
  const auxiliary = new Set(
    view.manifest.members.filter((m) => m.lane === "generated").map((m) => m.path),
  );
  const packages = lookup("packages", Schema.Array(D.PackageNode), function* (root) {
    return yield* discover(view, root);
  });
  const owner: Graph["owner"] = lookup("owner", Schema.NullOr(D.PackageNode), function* (path) {
    if (auxiliary.has(path)) return { value: null, gaps: [] };
    const { value, issues, warnings } = yield* packages(".");
    const relevant = issues.filter(
      (i) => !i.memberRoot || within({ root: i.memberRoot, file: path }),
    );
    const physical = packageOwner(value, path);
    if (!path.endsWith(".rs")) return { value: physical, warnings, ...grouped(relevant) };
    const owners = new Set(
      (yield* rust(".")).filter((m) => m.path === path).map((m) => m.target.pkg),
    );
    if (owners.size > 1) return { value: null, gaps: [path + ": ambiguous Cargo ownership"] };
    return { value: [...owners][0] ?? physical, warnings, ...grouped(relevant) };
  });
  const source = lookup("source", Schema.NullOr(Schema.String), function* (path) {
    const gaps: string[] = [];
    return { value: yield* contents({ view, path, gaps }), gaps };
  });
  const { rust, ...queries } = syntaxQueries({ view, parse, owner, packages });
  const graph = {
    ...queries,
    deferred: deferredQuery({ parse, imports: queries.imports }),
    ...automationQueries({ parse, paths: view.glob("**/*") }),
    lifecycle: lifecycleQuery(parse),
    cohesion: cohesion(view, queries.linked),
    typescriptFacts: typescriptQuery(parse, queries.imports),
    source,
    ...(yield* operationScopes({ view, parse, linked: queries.linked })),
    owner,
    packages,
    ...edgeQueries(view, queries.imports),
    ...symbolQueries(view, parse, queries.linked),
  };
  return { ...graph, closure: closure(view, graph) };
});

function edgeQueries(view: Snapshot, imports: Graph["imports"]) {
  const edges = lookup("adjacency", Adjacency, function* () {
    return yield* adjacency({ view, imports });
  });
  const reverse = lookup("reverse", Schema.Array(D.Path), function* (path) {
    return incoming({ graph: yield* edges("."), path });
  });
  function groups(name: string, mode: "all" | "ordered" | "runtime") {
    return lookup(name, Schema.Array(Schema.Array(D.Path)), function* (path) {
      return componentsOf({ graph: yield* edges("."), root: path, projection: mode });
    });
  }
  return {
    reverse,
    components: groups("components", "all"),
    runtimeComponents: groups("runtimeComponents", "runtime"),
    orderedComponents: groups("orderedComponents", "ordered"),
  };
}

type LinkedQuery = ReturnType<typeof syntaxQueries>["linked"];

type OperationInput = { view: Snapshot; parse: ParseFile; linked: LinkedQuery };
const operationScopes = Effect.fnUntraced(function* (input: OperationInput) {
  const closed = yield* primitiveScope(input);
  const operations = operationQueries(input);
  const discovery = operationQueries({ ...input, primitive: true });
  const primitiveOperations = Effect.fnUntraced(function* (path: string) {
    const query = path.endsWith(".py") || (yield* closed) ? discovery : operations;
    return yield* query(path);
  });
  return { operations, primitiveOperations };
});

function operationQueries({
  view,
  parse,
  linked,
  primitive = false,
}: OperationInput & { primitive?: boolean }) {
  const syntax = lookup(
    primitive ? "primitiveSites" : "sites",
    Schema.NullOr(D.Local),
    function* (path) {
      const { value: file, ...coverage } = yield* linked(path);
      if (!file) return { value: null, ...coverage };
      const parsed = yield* parse(path);
      if (!parsed.value) return { value: null, gaps: parsed.gaps };
      const source = parsed.source.forOperations();
      const log = new Operations({ source, file, primitive });
      if (parsed.program) {
        if (primitive) yield* dispatchKeys({ program: parsed.program, parse, log });
        typescriptOperations(log, parsed.program);
      } else if (file.language === "python") pythonOperations(log);
      else if (parsed.rust) rustOperations({ log, syntax: parsed.rust });
      const { sites, exports } = log;
      const { dataExports, dataChecks } = log.data;
      return {
        value: { file, sites, exports, dataExports, dataChecks, operationGaps: source.gaps },
        ...coverage,
      };
    },
    parse.linked,
  );
  return lookup(
    primitive ? "primitiveOperations" : "operations",
    Schema.NullOr(D.FileOperations),
    function* (path) {
      const { value, ...coverage } = yield* syntax(path);
      if (!value) return { value: null, ...coverage };
      return yield* link(value, coverage, syntax, (file, name) =>
        dataMethod({ view, path: file, symbol: name }),
      );
    },
    parse.linked,
  );
}
