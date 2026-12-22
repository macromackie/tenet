import { Schema } from "effect";
import { Digest } from "../../snapshot/index.ts";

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
export type Span = typeof Span.Type;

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
export type RoleAssignment = typeof RoleAssignment.Type;

export const GraphWarning = Schema.Struct({
  kind: Schema.Literal("empty_workspace_glob"),
  path: Path,
  pattern: Text,
});
export type GraphWarning = typeof GraphWarning.Type;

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
export type GraphIssue = typeof GraphIssue.Type;

export const EdgeUsage = Schema.Literals(["runtime", "type", "test", "build", "structural"]);
export type EdgeUsage = typeof EdgeUsage.Type;

export const PackageKey = Schema.Struct({
  ecosystem: Schema.Literals(["node", "cargo", "python"]),
  manifest: Path,
  id: Text,
});
export type PackageKey = typeof PackageKey.Type;

export const SymbolRef = Schema.Struct({
  ...Span.fields,
  semanticKey: Schema.optionalKey(Text),
  id: SymbolId,
  name: Text,
  shape: Text,
  exported: Schema.Boolean,
  lines: Count,
  erased: Schema.optionalKey(Schema.Boolean),
  role: Schema.optionalKey(Role),
  role_reason: Schema.optionalKey(Text),
  module: Schema.optionalKey(Schema.Array(Text)),
  modulePath: Schema.optionalKey(Text),
  inline: Schema.optionalKey(Schema.Boolean),
}).check(Schema.makeFilter(({ id, path }) => id.slice(0, id.lastIndexOf("#")) === path));
export type SymbolRef = typeof SymbolRef.Type;

export const ImportEdge = Schema.Struct({
  ...Span.fields,
  id: Text,
  specifier: Text,
  kind: Schema.Literals(["static", "dynamic", "reexport", "require"]),
  typeOnly: Schema.Boolean,
  erased: Schema.Boolean,
  to: Schema.NullOr(Path),
  external: Schema.Boolean,
  usage: EdgeUsage,
  candidates: Schema.optionalKey(Schema.Array(Path)),
  module: Schema.optionalKey(Schema.Array(Text)),
  alias: Schema.optionalKey(Text),
  reference: Schema.optionalKey(Schema.Boolean),
  wildcards: Schema.optionalKey(Schema.Array(Text)),
  declaration: Schema.optionalKey(Schema.Boolean),
  sideEffectOnly: Schema.optionalKey(Schema.Literal(true)),
  issue: Schema.optionalKey(GraphIssue),
}).check(Schema.makeFilter(({ to, external }) => !external || to === null));
export type ImportEdge = typeof ImportEdge.Type;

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
export type PackageNode = typeof PackageNode.Type;

const Total = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const FunctionComplexity = Schema.Struct({
  name: Text,
  column: Count,
  parent: Schema.NullOr(Total),
  line: Count,
  endLine: Count,
  lines: Count,
  markupLines: Total,
  branches: Total,
  maxDepth: Total,
  weightedNesting: Total,
  awaits: Total,
  awaitsInBranches: Total,
  delegatedYields: Total,
  delegatedYieldsInBranches: Total,
  decisionDepth: Total,
  switchCases: Total,
  logicalBranches: Total,
  broadCatches: Total,
  messageSwitches: Total,
});
export type FunctionComplexity = typeof FunctionComplexity.Type;

export const LocalMetrics = Schema.Struct({
  path: Path,
  lines: Count,
  symbols: Schema.Array(SymbolRef),
  complexity: Schema.Array(FunctionComplexity),
}).check(Schema.makeFilter(({ path, symbols }) => symbols.every((s) => s.path === path)));
export type LocalMetrics = typeof LocalMetrics.Type;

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
export type FileFacts = typeof FileFacts.Type;

export type Language = FileFacts["language"];
