import type { ModuleUsage, TypeScriptFacts, OperationProfile } from "./syntax/typescript-schema.ts";
import type { Lookup, FileQueries } from "./resolution/file-queries.ts";
import { FileOperations, Local } from "./syntax/operation-schema.ts";
import { type Span, type SymbolRef, Path, PackageNode } from "./syntax/file-schema.ts";
import { Effect, Schema } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { grouped, type GraphError } from "./syntax/errors.ts";
import { nodeMetadata as readNodeMetadata } from "./resolution/node-manifest.ts";
import { discover, packageOwner } from "./resolution/packages.ts";
import { impactParser } from "./impact/caller-model.ts";
import { syntaxQueries } from "./resolution/syntax-queries.ts";
import type { ParseFile } from "./resolution/parser.ts";
import { memo, lookup, makeParseCache, type ParseCache } from "./resolution/parse-cache.ts";
import { typescriptQueries } from "./operations/typescript-facts.ts";
import { contents, within } from "./syntax/source.ts";
import { adjacency, type Imports } from "./resolution/adjacency.ts";
import {
  incoming,
  componentsOf,
  siblingDirectories as directoriesFor,
} from "./resolution/components.ts";
import { symbolQueries } from "./impact/symbol-queries.ts";
import { lifecycleQuery } from "./operations/lifecycle.ts";
import { cohesion, type CapabilityCluster } from "./resolution/cohesion.ts";
import { automationQueries, type AutomationQueries } from "./automation/automation-facts.ts";
import { executionCommands } from "./automation/command-sinks.ts";
import { closure, type Closure } from "./impact/closure.ts";
import { dataMethod } from "./resolution/resolve-imports.ts";
import { Operations } from "./operations/operation-log.ts";
import { typescriptOperations } from "./operations/typescript-operations.ts";
import { deferredQuery } from "./operations/deferred-query.ts";
import { dispatchKeys } from "./operations/dispatch-keys.ts";
import { primitiveScope } from "./operations/primitive-flow.ts";
import { link, linkSchema, operations } from "./operations/link-operations.ts";
import { pythonOperations } from "./operations/python-operations.ts";
import { rustOperations } from "./operations/rust-operations.ts";

/** File queries take snapshot paths. Package and component roots accept ".". */
export type Graph = FileQueries &
  AutomationQueries & {
    lifecycle: Lookup<readonly OperationProfile[]>;
    closure: Closure;
    reconcile: NonNullable<ParseCache["summaries"]>["reconcile"] | undefined;
    moduleFacts: ReturnType<typeof impactParser>["moduleFacts"];
    cohesion: Lookup<readonly CapabilityCluster[]>;
    moduleUsage: Lookup<ModuleUsage | null>;
    typescriptFacts: Lookup<TypeScriptFacts | null>;
    operations: Lookup<FileOperations | null>;
    deferred: ReturnType<typeof deferredQuery>;
    primitiveOperations: Lookup<FileOperations | null>;
    /** References and implementations take a SymbolRef.id, including its path. */
    references: Lookup<readonly Span[]>;
    implementations: Lookup<readonly SymbolRef[]>;
    search: Lookup<readonly Span[]>;
    components: Lookup<readonly (readonly string[])[]>;
    orderedComponents: Lookup<readonly (readonly string[])[]>;
    runtimeComponents: Lookup<readonly (readonly string[])[]>;
  };

export const nodeMetadata: (input: {
  path: string;
  graph: Graph;
}) => ReturnType<typeof readNodeMetadata> = readNodeMetadata;
export { configurationInputs } from "./impact/closure.ts";
export { changedExports } from "./impact/symbol-impact.ts";
export { type ModuleUsage, TypeScriptFacts } from "./syntax/typescript-schema.ts";
export { testOnly as rustTestOnly } from "./syntax/rust-items.ts";
export { rustCode } from "./syntax/rust-macros.ts";

export { shortestCycle, stronglyConnected } from "./resolution/components.ts";
export function siblingDirectories(
  ...edge: [path: string, target: string] | [pair: { path: string; target: string }]
) {
  if (edge.length === 1) return directoriesFor(edge[0]);
  const [path, target] = edge;
  return directoriesFor({ path, target });
}
export { extractorVersion } from "./resolution/summaries.ts";
export { publicEntry } from "./resolution/javascript-imports.ts";
export { diagnostic, type GraphError } from "./syntax/errors.ts";
export { packageOwner, packageMatches } from "./resolution/packages.ts";
export { OperationProfile } from "./syntax/typescript-schema.ts";
export type { TestFact } from "./automation/test-facts.ts";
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
} from "./automation/execution-graph.ts";
export { miseFiles, configRoot, fileTask } from "./automation/mise-discovery.ts";
export { matches, task, type Command } from "./automation/shell-commands.ts";
export {
  configured,
  discovered,
  runnerConfig,
  type Selection,
} from "./automation/test-selection.ts";
export { environmentFacts, type ConfigurationFact } from "./automation/configuration-facts.ts";
export { type OwnershipFact } from "./automation/ownership-facts.ts";
export { compilerIncludes, resolveTsConfig, type ResolvedTsConfig } from "./resolution/tsconfig.ts";
export { Boundary } from "./impact/closure.ts";
export type {
  GraphIssue,
  LocalMetrics,
  RoleAssignment,
  EdgeUsage,
  FileFacts,
  Span,
  SymbolRef,
  ImportEdge,
  PackageNode,
} from "./syntax/file-schema.ts";
export type { Resolution } from "./resolution/file-queries.ts";
export type { FileOperations, OperationRef, ExportOrigin } from "./syntax/operation-schema.ts";
export { makeParseCache, type ParseCache };
export {
  generatedHeader,
  roleAssignment,
  readGeneratedPatterns,
  detectLanguageManifests,
  type FileRole,
} from "./syntax/roles.ts";

export const createGraph = Effect.fn("tenet.graph.createGraph")(function* (
  view: Snapshot,
  cache: ParseCache,
  side: "base" | "head" = "head",
): Effect.fn.Return<Graph, GraphError> {
  yield* Effect.annotateCurrentSpan({ snapshot: view.id });
  const parse = impactParser(view, cache);
  const paths = view.glob("**/*");
  const auxiliary = new Set(
    view.manifest.members.filter((m) => m.lane === "generated").map((m) => m.path),
  );
  const packages = lookup("packages", Schema.Array(PackageNode), function* (root) {
    return yield* discover(view, root);
  });
  const owner: Graph["owner"] = lookup("owner", Schema.NullOr(PackageNode), function* (path) {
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
  const { rust, ...queries } = syntaxQueries({ view, parse, owner, packages });
  const { relations, ...symbols } = symbolQueries({ view, parse, cache, ...queries });
  const graph = {
    ...queries,
    reconcile: cache.summaries?.reconcile,
    moduleFacts: parse.moduleFacts,
    deferred: deferredQuery({ parse, imports: queries.imports }),
    ...automationQueries({ parse, paths }),
    lifecycle: lifecycleQuery(parse),
    cohesion: cohesion(view, queries.linked),
    ...typescriptQueries(parse, queries.imports),
    source: sourceQuery(view),
    ...(yield* operationScopes({ view, parse, linked: queries.linked })),
    owner,
    packages,
    ...edgeQueries(view, queries.imports, side),
    ...symbols,
  };
  const automationFacts = executionCommands({ ...graph, parse, paths });
  return { ...graph, automationFacts, closure: closure(view, graph, parse, relations) };
});

function sourceQuery(view: Snapshot) {
  return lookup("source", Schema.NullOr(Schema.String), function* (path) {
    const gaps: string[] = [];
    return { value: yield* contents({ view, path, gaps }), gaps };
  });
}

function edgeQueries(view: Snapshot, imports: Imports, side: "base" | "head") {
  const edges = memo(() => adjacency({ view, imports, side }));
  const reverse = lookup("reverse", Schema.Array(Path), function* (path) {
    return incoming({ graph: yield* edges("."), path });
  });
  function groups(name: string, mode: "all" | "ordered" | "runtime") {
    return lookup(name, Schema.Array(Schema.Array(Path)), function* (path) {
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
    Schema.NullOr(Local),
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
        value: {
          path,
          language: file.language,
          sites,
          exports,
          dataExports,
          dataChecks,
          operationGaps: source.gaps,
        },
        ...coverage,
      };
    },
    parse.linked,
  );
  const name = primitive ? "primitiveOperations" : "operations";
  return lookup(name, Schema.NullOr(FileOperations), function* (path) {
    const { value, ...coverage } = yield* syntax(path);
    if (!value) return { value: null, ...coverage };
    const compute = link(value, coverage, syntax, (file, name) =>
      dataMethod({ view, path: file, symbol: name }),
    );
    const result = yield* parse.linked?.(name, path, linkSchema(value), compute) ?? compute;
    return { ...result, value: operations(value, result.value) };
  });
}
