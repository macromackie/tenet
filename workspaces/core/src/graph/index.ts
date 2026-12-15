import { Context, Effect, Schema } from "effect";
import * as K from "../kernel/index.ts";
import { bind, type Snapshot } from "../snapshot/index.ts";
import { dataMethod } from "./json.ts";
import * as D from "./decode.ts";
import { graphError, type GraphError, type ReadError } from "./errors.ts";
import { discover, ownerOf } from "./packages.ts";
import { parseFile } from "./parse.ts";
import { Operations, typescriptOperations } from "./operations.ts";
import { link } from "./link.ts";
import { pythonOperations } from "./python.ts";
import { rustOperations } from "./rust.ts";
import { resolveImports } from "./resolve.ts";
import { adjacency, Adjacency, incoming } from "./reverse.ts";
import { componentsOf } from "./components.ts";
import { lookupSymbol, searchText } from "./symbols.ts";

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
export type Resolution<T> = { readonly value: T; readonly gaps: readonly string[] };
type Lookup<T extends K.Json> = K.Query<string, Resolution<T>, GraphError, never>;

/** File queries take snapshot paths. Package and component roots accept ".". */
export type Graph = {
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

function freeze(value: K.Json) {
  if (!value || typeof value !== "object") return;
  for (const child of Object.values(value)) freeze(child);
  Object.freeze(value);
}

// The runtime revalidates even in-memory hits. Only reuse objects frozen by this codec.
function output<T extends K.Json>(value: Schema.Codec<T>) {
  const decode = K.decodeSchema(Schema.Struct({ value, gaps: Schema.Array(D.Text) }));
  const known = new WeakSet<object>();
  function cached(raw: unknown): raw is Resolution<T> {
    return typeof raw === "object" && raw !== null && known.has(raw);
  }
  return (raw: unknown) => {
    if (cached(raw)) return Effect.succeed(raw);
    return Effect.map(decode(raw), (result) => {
      freeze(result);
      known.add(result);
      return result;
    });
  };
}

function register<T extends K.Json>(
  rt: K.QueryRuntime,
  name: string,
  input: Lookup<T>["input"],
  schema: Schema.Codec<T>,
  evaluate: (read: K.Reader, key: string) => Effect.fn.Return<Resolution<T>, ReadError>,
) {
  const run = Effect.fnUntraced(evaluate);
  const query: Lookup<T> = {
    name: "graph." + name,
    version: 6,
    kind: "derived",
    input,
    output: output(schema),
    evaluate: Effect.fn(`tenet.graph.${name}`)(function* (read: K.Reader, key: string) {
      return yield* run(read, key).pipe(Effect.mapError(graphError));
    }),
  };
  return rt.register(query).pipe(Effect.as(Object.freeze(query)), Effect.mapError(graphError));
}

/** Bind once per snapshot, using the same scoped runtime for all subsequent reads. */
export const createGraph = Effect.fn("tenet.graph.createGraph")(function* (
  view: Snapshot,
  rt: K.QueryRuntime,
): Effect.fn.Return<Graph, GraphError> {
  yield* bind(view, rt).pipe(Effect.mapError(graphError));
  const file = view.file.input;
  const { packages, owner } = yield* packageQueries(view, rt);
  const syntax = yield* register(
    rt,
    "syntax",
    file,
    Schema.NullOr(D.Local),
    function* (read, path) {
      return yield* extract(view, read, path, owner, packages);
    },
  );
  const facts = yield* register(
    rt,
    "facts",
    file,
    Schema.NullOr(D.FileFacts),
    function* (read, path) {
      const { value, gaps } = yield* read.get(syntax, path);
      return { value: value?.file ?? null, gaps };
    },
  );
  const imports = yield* register(
    rt,
    "imports",
    file,
    Schema.Array(D.ImportEdge),
    function* (read, path) {
      const { value, gaps } = yield* read.get(facts, path);
      return { value: value?.imports ?? [], gaps };
    },
  );
  const operations = yield* operationQueries(view, rt, syntax);
  const edges = yield* edgeQueries(view, rt, imports);
  const symbols = yield* symbolQueries(view, rt, facts);
  return { facts, operations, owner, packages, imports, ...edges, ...symbols };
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
      return yield* ownerOf(view, read, path);
    },
  );

  return { packages, owner };
});

const operationQueries = Effect.fnUntraced(function* (
  view: Snapshot,
  rt: K.QueryRuntime,
  syntax: Lookup<typeof D.Local.Type | null>,
) {
  const file = view.file.input;
  const origins = yield* register(
    rt,
    "origins",
    file,
    Schema.Array(D.ExportOrigin),
    function* (read, path) {
      const { value, gaps } = yield* read.get(syntax, path);
      return { value: value?.exports ?? [], gaps };
    },
  );
  return yield* register(
    rt,
    "operations",
    file,
    Schema.NullOr(D.FileOperations),
    function* (read, path) {
      const { value, gaps } = yield* read.get(syntax, path);
      if (!value) return { value: null, gaps };
      return yield* link(
        value,
        gaps,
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
  owner: Graph["owner"],
  packages: Graph["packages"],
) {
  const parsed = yield* parseFile(view, read, path);
  if (!parsed.value) return { value: null, gaps: parsed.gaps };
  const { source, program } = parsed;
  const { value: file, gaps } = yield* resolveImports(
    { view, read, owner, packages },
    parsed.value,
    parsed.gaps,
  );
  const offset = source.gaps.length;
  const log = new Operations(source, file);
  if (program) typescriptOperations(log, program);
  else if (file.language === "python") pythonOperations(log);
  else rustOperations(log);
  const { sites, exports } = log;
  return { value: { file, sites, exports, operationGaps: source.gaps.slice(offset) }, gaps };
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
  readGeneratedPatterns,
  detectLanguageManifests,
  type FileRole,
} from "./roles.ts";
export { analyzeComplexity, type FunctionComplexity } from "./complexity.ts";
