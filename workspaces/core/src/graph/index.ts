import { Context, Effect, Schema } from "effect";
import * as K from "../kernel/index.ts";
import { bind, type Snapshot } from "../snapshot/index.ts";
import { dataMethod } from "./json.ts";
import * as D from "./decode.ts";
import { graphError, type GraphError } from "./errors.ts";
import { discover } from "./packages.ts";
import { packageOwner } from "./package-identity.ts";
import { parseFile, shareSyntax } from "./parse.ts";
import { Operations, typescriptOperations } from "./operations.ts";
import { link } from "./link.ts";
import { pythonOperations } from "./python.ts";
import { rustOperations } from "./rust.ts";
import { register } from "./query.ts";
import { syntaxQueries } from "./metrics.ts";
import { contents, within } from "./inputs.ts";
import { grouped } from "./issues.ts";
import { adjacency, Adjacency, incoming } from "./reverse.ts";
import { componentsOf } from "./components.ts";
import { lookupSymbol, searchText } from "./symbols.ts";

export { extractorVersion } from "./parse.ts";
export { publicEntry } from "./javascript.ts";
export { diagnostic } from "./issues.ts";
export { packageOwner, packageMatches, ecosystemOf } from "./package-identity.ts";
export type LocalMetrics = typeof D.LocalMetrics.Type;
export const GraphIssue = D.GraphIssue;
export type GraphIssue = typeof D.GraphIssue.Type;
export const GraphWarning = D.GraphWarning;
export type GraphWarning = typeof D.GraphWarning.Type;
export type RoleAssignment = typeof D.RoleAssignment.Type;
export type EdgeUsage = typeof D.EdgeUsage.Type;
export type PackageKey = typeof D.PackageKey.Type;

export {
  type GraphError,
  GraphDecodeError,
  GraphInvalidError,
  GraphParseError,
  GraphSnapshotError,
} from "./errors.ts";

export type FileFacts = typeof D.FileFacts.Type;
export type Language = FileFacts["language"];
export type FileOperations = typeof D.FileOperations.Type;
export type OperationRef = typeof D.OperationRef.Type;
export type ExportOrigin = typeof D.ExportOrigin.Type;
export type Span = typeof D.Span.Type;
export type SymbolRef = typeof D.SymbolRef.Type;
export type ImportEdge = typeof D.ImportEdge.Type;
export type PackageNode = typeof D.PackageNode.Type;

/** A nonempty gap list means the value supplies only partial evidence. */
export type Resolution<T> = {
  readonly value: T;
  readonly gaps: readonly string[];
  readonly issues?: readonly GraphIssue[];
  readonly warnings?: readonly GraphWarning[];
};
export type Lookup<T extends K.Json> = K.Query<string, Resolution<T>, GraphError, never>;

/** File queries take snapshot paths. Package and component roots accept ".". */
export type Graph = {
  source: Lookup<string | null>;
  metrics: Lookup<LocalMetrics | null>;
  role: Lookup<RoleAssignment>;
  /** Resolved import targets, declarations and their combined coverage. */
  linked: Lookup<FileFacts | null>;
  /** Local declarations and import sites. Read imports or linked for resolved edges. */
  facts: Lookup<FileFacts | null>;
  operations: Lookup<FileOperations | null>;
  owner: Lookup<PackageNode | null>;
  packages: Lookup<readonly PackageNode[]>;
  imports: Lookup<readonly ImportEdge[]>;
  reverse: Lookup<readonly string[]>;
  /** References and implementations take a SymbolRef.id, including its path. */
  references: Lookup<readonly Span[]>;
  implementations: Lookup<readonly SymbolRef[]>;
  search: Lookup<readonly Span[]>;
  components: Lookup<readonly (readonly string[])[]>;
  orderedComponents: Lookup<readonly (readonly string[])[]>;
  runtimeComponents: Lookup<readonly (readonly string[])[]>;
};

export class GraphService extends Context.Service<GraphService, Graph>()("tenet/graph/Graph") {}

/** Bind once per snapshot, using the same scoped runtime for all subsequent reads. */
export const createGraph = Effect.fn("tenet.graph.createGraph")(function* (
  view: Snapshot,
  rt: K.QueryRuntime,
  previous?: Snapshot,
): Effect.fn.Return<Graph, GraphError> {
  if (previous) shareSyntax(view, previous);
  yield* bind(view, rt).pipe(Effect.mapError(graphError));
  const file = view.file.input;
  const { packages, owner } = yield* packageQueries(view, rt);
  const source = yield* register(
    rt,
    "source",
    file,
    Schema.NullOr(Schema.String),
    function* (read, path) {
      const gaps: string[] = [];
      return { value: yield* contents(view, read, path, gaps), gaps };
    },
  );
  const queries = yield* syntaxQueries(view, rt, owner, packages);
  const operations = yield* operationQueries(view, rt, queries.linked);
  const edges = yield* edgeQueries(view, rt, queries.imports);
  const symbols = yield* symbolQueries(view, rt, queries.linked);
  return { ...queries, source, operations, owner, packages, ...edges, ...symbols };
});

const packageQueries = Effect.fnUntraced(function* (view: Snapshot, rt: K.QueryRuntime) {
  const root = view.list.input;
  const packages = yield* register(
    rt,
    "packages",
    root,
    Schema.Array(D.PackageNode),
    function* (read, path) {
      return yield* discover(view, read, path);
    },
  );
  const owner = yield* register(
    rt,
    "owner",
    root,
    Schema.NullOr(D.PackageNode),
    function* (read, path) {
      const { value, issues = [] } = yield* read.get(packages, ".");
      const relevant = issues.filter((i) => !i.memberRoot || within(i.memberRoot, path));
      return { value: packageOwner(value, path), ...grouped(relevant) };
    },
  );

  return { packages, owner };
});

const operationQueries = Effect.fnUntraced(function* (
  view: Snapshot,
  rt: K.QueryRuntime,
  linked: Graph["linked"],
) {
  const file = view.file.input;
  const syntax = yield* register(rt, "sites", file, Schema.NullOr(D.Local), function* (read, path) {
    return yield* extract(view, read, path, linked);
  });
  const origins = yield* register(
    rt,
    "origins",
    file,
    Schema.Array(D.ExportOrigin),
    function* (read, path) {
      const { value, ...coverage } = yield* read.get(syntax, path);
      return { value: value?.exports ?? [], ...coverage };
    },
  );
  return yield* register(
    rt,
    "operations",
    file,
    Schema.NullOr(D.FileOperations),
    function* (read, path) {
      const { value, ...coverage } = yield* read.get(syntax, path);
      if (!value) return { value: null, ...coverage };
      return yield* link(
        value,
        coverage,
        (file) => read.get(origins, file),
        (path, name) => dataMethod(view, read, path, name),
      );
    },
  );
});

const extract = Effect.fnUntraced(function* (
  view: Snapshot,
  read: K.Reader,
  path: string,
  linked: Graph["linked"],
) {
  const { value: file, ...coverage } = yield* read.get(linked, path);
  if (!file) return { value: null, ...coverage };
  const parsed = yield* parseFile(view, read, path);
  if (!parsed.value) return { value: null, gaps: parsed.gaps };
  const { program } = parsed;
  const source = parsed.source.forOperations();
  const log = new Operations(source, file);
  if (program) typescriptOperations(log, program);
  else if (file.language === "python") pythonOperations(log);
  else rustOperations(log);
  const { sites, exports } = log;
  return { value: { file, sites, exports, operationGaps: source.gaps }, ...coverage };
});

const edgeQueries = Effect.fnUntraced(function* (
  view: Snapshot,
  rt: K.QueryRuntime,
  imports: Graph["imports"],
) {
  const root = view.list.input;
  const edges = yield* register(rt, "adjacency", root, Adjacency, function* (read) {
    return yield* adjacency(view, read, imports);
  });
  const reverse = yield* register(
    rt,
    "reverse",
    view.file.input,
    Schema.Array(D.Path),
    function* (read, path) {
      return incoming(yield* read.get(edges, "."), path);
    },
  );
  function groups(name: string, mode: "all" | "ordered" | "runtime") {
    return register(rt, name, root, Schema.Array(Schema.Array(D.Path)), function* (read, path) {
      return componentsOf(yield* read.get(edges, "."), path, mode);
    });
  }
  const components = yield* groups("components", "all");
  const runtimeComponents = yield* groups("runtimeComponents", "runtime");
  const orderedComponents = yield* groups("orderedComponents", "ordered");
  return { reverse, components, runtimeComponents, orderedComponents };
});

const symbolQueries = Effect.fnUntraced(function* (
  view: Snapshot,
  rt: K.QueryRuntime,
  facts: Graph["facts"],
) {
  const spans = Schema.Array(D.Span);
  const search = yield* register(
    rt,
    "search",
    K.decodeSchema(D.Text),
    spans,
    function* (read, term) {
      return yield* searchText(view, read, term);
    },
  );
  const symbolId = K.decodeSchema(D.SymbolId);
  const references = yield* register(rt, "references", symbolId, spans, function* (read, id) {
    const { refs, gaps } = yield* lookupSymbol(view, read, facts, id);
    return { value: refs, gaps };
  });
  const implementations = yield* register(
    rt,
    "implementations",
    symbolId,
    Schema.Array(D.SymbolRef),
    function* (read, id) {
      const { matches, gaps } = yield* lookupSymbol(view, read, facts, id);
      return { value: matches, gaps };
    },
  );
  return { search, references, implementations };
});

export { resolveTsConfig, type ResolvedTsConfig } from "./tsconfig.ts";
export {
  classifyFileRole,
  roleAssignment,
  readGeneratedPatterns,
  detectLanguageManifests,
  type FileRole,
} from "./roles.ts";
export { analyzeComplexity, type FunctionComplexity } from "./complexity.ts";
