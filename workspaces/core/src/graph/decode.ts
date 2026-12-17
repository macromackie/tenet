import { Schema } from "effect";
import { Digest } from "../snapshot/index.ts";

export const Text = Schema.NonEmptyString.check(Schema.makeFilter((s) => s.isWellFormed()));
export const Path = Text.check(
  Schema.makeFilter(
    (s) => !/^[A-Za-z]:|[\0\\]|(?:^|\/)(?:\.{1,2}|\.git|\.tenet)?(?:\/|$)/u.test(s),
  ),
);
const isPath = Schema.is(Path);
export const SymbolId = Text.check(
  Schema.makeFilter((id) => {
    const split = id.lastIndexOf("#");
    return split > 0 && split < id.length - 1 && isPath(id.slice(0, split));
  }),
);
const Count = Schema.Int.check(Schema.isGreaterThan(0));
export const Span = Schema.Struct({ path: Path, line: Count, column: Count });

export const Role = Schema.Literals([
  "production",
  "test",
  "story",
  "tooling",
  "generated",
  "config",
]);
export const RoleAssignment = Schema.Struct({
  role: Role,
  reason: Text,
  source: Schema.Literals(["explicit", "attribute", "generated", "path", "default"]),
});
export const GraphWarning = Schema.Struct({
  kind: Schema.Literal("empty_workspace_glob"),
  path: Path,
  pattern: Text,
});
export const GraphIssue = Schema.Struct({
  ...Span.fields,
  id: Digest,
  macro: Schema.optionalKey(
    Schema.Struct({
      start: Schema.Natural,
      end: Schema.Natural,
      path: Text,
      binding: Schema.optionalKey(Text),
      module: Schema.optionalKey(Schema.Array(Text)),
    }),
  ),
  detail: Text,
  origin: Schema.optionalKey(
    Schema.Literals(["declared_generated", "cargo_out_dir", "argv_bundle", "file_url"]),
  ),
  input: Schema.optionalKey(Path),
  memberRoot: Schema.optionalKey(Path),
  kind: Schema.Literals([
    "parse",
    "resolution",
    "dynamic_import",
    "generated_input",
    "macro_expansion",
    "ownership",
  ]),
});
export const EdgeUsage = Schema.Literals(["runtime", "type", "test", "build", "structural"]);
export const PackageKey = Schema.Struct({
  ecosystem: Schema.Literals(["node", "cargo", "python"]),
  manifest: Path,
  id: Text,
});

export const SymbolRef = Schema.Struct({
  ...Span.fields,
  id: SymbolId,
  name: Text,
  shape: Text,
  role: Schema.optionalKey(Role),
  role_reason: Schema.optionalKey(Text),
  semanticKey: Schema.optionalKey(Text),
  module: Schema.optionalKey(Schema.Array(Text)),
  modulePath: Schema.optionalKey(Text),
  inline: Schema.optionalKey(Schema.Boolean),
  lines: Count,
  exported: Schema.Boolean,
  erased: Schema.optionalKey(Schema.Boolean),
}).check(Schema.makeFilter(({ id, path }) => id.slice(0, id.lastIndexOf("#")) === path));

export const ImportEdge = Schema.Struct({
  ...Span.fields,
  id: Text,
  candidates: Schema.optionalKey(Schema.Array(Path)),
  specifier: Text,
  usage: EdgeUsage,
  module: Schema.optionalKey(Schema.Array(Text)),
  alias: Schema.optionalKey(Text),
  reference: Schema.optionalKey(Schema.Boolean),
  wildcards: Schema.optionalKey(Schema.Array(Text)),
  declaration: Schema.optionalKey(Schema.Boolean),
  sideEffectOnly: Schema.optionalKey(Schema.Literal(true)),
  issue: Schema.optionalKey(GraphIssue),
  kind: Schema.Literals(["static", "dynamic", "reexport", "require"]),
  typeOnly: Schema.Boolean,
  erased: Schema.Boolean,
  to: Schema.NullOr(Path),
  external: Schema.Boolean,
}).check(Schema.makeFilter(({ to, external }) => !external || to === null));

export const PackageNode = Schema.Struct({
  ...PackageKey.fields,
  library: Schema.optionalKey(Path),
  crateName: Schema.optionalKey(Text),
  testTargets: Schema.optionalKey(Schema.Array(Path)),
  virtual: Schema.Boolean,
  peerDependencies: Schema.Array(Text),
  optionalDependencies: Schema.Array(Text),
  buildDependencies: Schema.Array(Text),
  exports: Schema.optionalKey(Schema.Record(Text, Schema.Array(Text))),
  digest: Digest,
  root: Schema.Union([Schema.Literal("."), Path]),
  entries: Schema.Array(Path),
  bin: Schema.Array(Path),
  private: Schema.Boolean,
  manifestDependencies: Schema.Array(Text),
  dependencies: Schema.Array(Text),
  runtimeDependencies: Schema.Array(Text),
  devDependencies: Schema.Array(Text),
  isPrivateHost: Schema.Boolean,
});

const Total = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const FunctionComplexity = Schema.Struct({
  column: Count,
  parent: Schema.NullOr(Total),
  delegatedYields: Total,
  delegatedYieldsInBranches: Total,
  decisionDepth: Total,
  switchCases: Total,
  logicalBranches: Total,

  name: Text,
  line: Count,
  endLine: Count,
  lines: Count,
  markupLines: Total,
  branches: Total,
  maxDepth: Total,
  weightedNesting: Total,
  awaits: Total,
  awaitsInBranches: Total,
  broadCatches: Total,
  messageSwitches: Total,
});
export const LocalMetrics = Schema.Struct({
  path: Path,
  lines: Count,
  symbols: Schema.Array(SymbolRef),
  complexity: Schema.Array(FunctionComplexity),
}).check(Schema.makeFilter(({ path, symbols }) => symbols.every((s) => s.path === path)));
const Expansion = Schema.Struct({ module: Schema.Array(Text), issue: GraphIssue });
export const FileFacts = Schema.Struct({
  includes: Schema.optionalKey(Schema.Array(Expansion)),
  globalScript: Schema.optionalKey(Schema.Boolean),
  role: Schema.optionalKey(RoleAssignment),
  ...LocalMetrics.fields,
  language: Schema.Literals(["typescript", "python", "rust"]),
  imports: Schema.Array(ImportEdge),
  effects: Schema.Array(Text),
}).check(
  Schema.makeFilter(({ path, symbols, imports }) =>
    [...symbols, ...imports].every((item) => item.path === path),
  ),
);

const operation = {
  ...Span.fields,
  kind: Schema.Literals([
    "eval",
    "dynamic-import",
    "child-process",
    "fs-write",
    "unsafe-block",
    "raw-sql",
    "network",
    "call",
  ]),
  target: Text,
  callee: Schema.NullOr(Text),
};

export const OperationRef = Schema.Struct({ ...operation, id: Text }).check(
  Schema.makeFilter(({ id, path, kind, target }) => {
    const suffix = ":" + kind + ":" + target;
    const split = id.lastIndexOf("#");
    return (
      id.startsWith(path + "@") &&
      id.slice(0, split).endsWith(suffix) &&
      /^(?:0|[1-9]\d*)$/u.test(id.slice(split + 1)) &&
      split > path.length + 1 + suffix.length
    );
  }),
);

const Invocation = Schema.Struct({
  ...Span.fields,
  targetPath: Schema.NullOr(Path),
  symbol: Text,
});

export const ExportOrigin = Schema.Struct({
  ...Span.fields,
  sourcePath: Schema.NullOr(Path),
  sourceModule: Schema.optionalKey(Text),
  sourceName: Schema.NullOr(Text),
  factory: Schema.optionalKey(Schema.Boolean),
  exportedName: Text,
  localName: Text,
  wildcard: Schema.Boolean,
  typeOnly: Schema.Boolean,
}).check(
  Schema.makeFilter(({ sourcePath, sourceModule, sourceName }) => {
    if (sourcePath && sourceModule) return "Conflicting export origins";
    return !(sourcePath || sourceModule) || sourceName !== null;
  }),
);

export const FileOperations = Schema.Struct({
  path: Path,
  operations: Schema.Array(OperationRef),
  calls: Schema.Array(Invocation),
  exports: Schema.Array(ExportOrigin),
}).check(
  Schema.makeFilter(({ path, operations, calls, exports }) => {
    if (new Set(operations.map((o) => o.id)).size !== operations.length)
      return "Duplicate operation identity";
    return [...operations, ...calls, ...exports].every((item) => item.path === path);
  }),
);

export const Site = Schema.Struct({
  ...operation,
  owner: Text,
  targetPath: Schema.NullOr(Path),
  symbol: Schema.NullOr(Text),
  factory: Schema.Boolean,
});

export const Local = Schema.Struct({
  file: FileFacts,
  sites: Schema.Array(Site),
  exports: Schema.Array(ExportOrigin),
  operationGaps: Schema.Array(Text),
  dataExports: Schema.Array(Text),
  dataChecks: Schema.Array(
    Schema.Struct({ path: Path, name: Text, gap: Text, exported: Schema.optionalKey(Text) }),
  ),
}).check(
  Schema.makeFilter(({ file, sites, exports }) =>
    [...sites, ...exports].every((item) => item.path === file.path),
  ),
);

export const FailureTest = Schema.Struct({
  ...Span.fields,
  predicate: Text,
  identity: Text,
});
export const FailureDispatch = Schema.Struct({
  ...FailureTest.fields,
  provenance: Schema.Array(Schema.Struct({ ...Span.fields, label: Text })),
});

export const LifecycleSite = Schema.Struct({
  kind: Schema.Literals([
    "acquire-release",
    "scope",
    "fork",
    "retry",
    "catch",
    "finalizer",
    "timeout",
  ]),
  location: Span,
});
export const OperationProfile = Schema.Struct({
  owner: Schema.String,
  generatorBody: Schema.Boolean,
  location: Span,
  direct: FunctionComplexity,
  nestedCallables: Schema.Natural,
  inclusiveBranches: Schema.Natural,
  inclusiveAwaits: Schema.Natural,
  inclusiveYields: Schema.Natural,
  conditionalSteps: Schema.Natural,
  maxDecisionDepth: Schema.Natural,
  sharedMutableBindings: Schema.Natural,
  lifecycle: Schema.Array(LifecycleSite),
  privateHelpers: Schema.Array(Span),
  transitions: Schema.Array(Schema.String),
});
