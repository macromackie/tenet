import { Effect, Schema } from "effect";

import { type Snapshot } from "../snapshot/index.ts";
import { dataMethod } from "./json.ts";
import * as D from "./decode.ts";
import { type GraphError } from "./errors.ts";
import { discover } from "./packages.ts";
import { packageOwner } from "./package-identity.ts";
import { parser, type ParseFile } from "./parse.ts";
import { Operations, typescriptOperations } from "./operations.ts";
import { link } from "./link.ts";
import { pythonOperations } from "./python.ts";
import { rustOperations } from "./rust.ts";
import { lookup, makeParseCache, type ParseCache } from "./cache.ts";
import { typescriptQuery } from "./typescript-facts.ts";
import { syntaxQueries } from "./metrics.ts";
import { contents, within } from "./inputs.ts";
import { grouped } from "./issues.ts";
import { adjacency, Adjacency, incoming } from "./reverse.ts";
import { componentsOf } from "./components.ts";
import { symbolQueries } from "./symbols.ts";

export { TypeScriptFacts } from "./typescript-facts.ts";
export { rustCode } from "./rust-declarations.ts";
export { stronglyConnected } from "./components.ts";
export { extractorVersion } from "./cache.ts";
export { publicEntry } from "./javascript.ts";
export { diagnostic } from "./issues.ts";
export { packageOwner, packageMatches } from "./package-identity.ts";
export { type GraphError } from "./errors.ts";

import { lifecycleQuery } from "./lifecycle.ts";
import { cohesion } from "./cohesion.ts";
import { automationQueries } from "./automation-facts.ts";
export { OperationProfile, type LifecycleSite } from "./lifecycle.ts";
export type { CapabilityCluster } from "./cohesion.ts";
export type { Assertion, TestFact } from "./test-facts.ts";
export {
  Execution,
  executable,
  js,
  manifest,
  register,
  traverse,
  verificationRoots,
  workflowPath,
  resolveCommand,
} from "./automation.ts";
export { entry, matches, task, type Command } from "./commands.ts";
export type { Action, WorkflowFacts } from "./embedded-programs.ts";
export {
  configured,
  discovered,
  includes,
  runnerConfig,
  testRun,
  type Selection,
} from "./test-selection.ts";
export {
  environmentFacts,
  introducedConfiguration,
  type ConfigurationFact,
} from "./configuration.ts";
export { ownershipCandidates, type OwnershipFact } from "./ownership.ts";
export { compilerIncludes } from "./tsconfig.ts";
import { closure } from "./closure.ts";
import type { Graph } from "./model.ts";
export {
  Boundary,
  GraphIssue,
  type Graph,
  type Resolution,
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
  const owner = lookup("owner", Schema.NullOr(D.PackageNode), function* (path) {
    if (auxiliary.has(path)) return { value: null, gaps: [] };
    const { value, issues, warnings } = yield* packages(".");
    const relevant = issues.filter((i) => !i.memberRoot || within(i.memberRoot, path));
    return { value: packageOwner(value, path), warnings, ...grouped(relevant) };
  });
  const source = lookup("source", Schema.NullOr(Schema.String), function* (path) {
    const gaps: string[] = [];
    return { value: yield* contents(view, path, gaps), gaps };
  });
  const queries = syntaxQueries(view, parse, owner, packages);
  const operations = operationQueries(view, parse, queries.linked);
  const edges = edgeQueries(view, queries.imports);
  const symbols = symbolQueries(view, parse, queries.linked);
  const typescriptFacts = typescriptQuery(parse, queries.imports);
  const graph = {
    ...queries,
    ...automationQueries(parse),
    lifecycle: lifecycleQuery(parse),
    cohesion: cohesion(view, queries.linked),
    typescriptFacts,
    source,
    operations,
    owner,
    packages,
    ...edges,
    ...symbols,
  };
  return { ...graph, closure: closure(view, graph) };
});

function operationQueries(view: Snapshot, parse: ParseFile, linked: Graph["linked"]) {
  const syntax = lookup("sites", Schema.NullOr(D.Local), function* (path) {
    const { value: file, ...coverage } = yield* linked(path);
    if (!file) return { value: null, ...coverage };
    const parsed = yield* parse(path);
    if (!parsed.value) return { value: null, gaps: parsed.gaps };
    const source = parsed.source.forOperations();
    const log = new Operations(source, file);
    if (parsed.program) typescriptOperations(log, parsed.program);
    else if (file.language === "python") pythonOperations(log);
    else rustOperations(log);
    const { sites, exports } = log;
    const { dataExports, dataChecks } = log.data;
    return {
      value: { file, sites, exports, dataExports, dataChecks, operationGaps: source.gaps },
      ...coverage,
    };
  });
  return lookup("operations", Schema.NullOr(D.FileOperations), function* (path) {
    const { value, ...coverage } = yield* syntax(path);
    if (!value) return { value: null, ...coverage };
    return yield* link(value, coverage, syntax, (file, name) => dataMethod(view, file, name));
  });
}

function edgeQueries(view: Snapshot, imports: Graph["imports"]) {
  const edges = lookup("adjacency", Adjacency, function* () {
    return yield* adjacency(view, imports);
  });
  const reverse = lookup("reverse", Schema.Array(D.Path), function* (path) {
    return incoming(yield* edges("."), path);
  });
  function groups(name: string, mode: "all" | "ordered" | "runtime") {
    return lookup(name, Schema.Array(Schema.Array(D.Path)), function* (path) {
      return componentsOf(yield* edges("."), path, mode);
    });
  }
  return {
    reverse,
    components: groups("components", "all"),
    runtimeComponents: groups("runtimeComponents", "runtime"),
    orderedComponents: groups("orderedComponents", "ordered"),
  };
}
export { resolveTsConfig, type ResolvedTsConfig } from "./tsconfig.ts";
export {
  roleAssignment,
  readGeneratedPatterns,
  detectLanguageManifests,
  type FileRole,
} from "./roles.ts";
export { type FunctionComplexity } from "./complexity.ts";
