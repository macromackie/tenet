import { Schema } from "effect";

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

export const SymbolRef = Schema.Struct({
  ...Span.fields,
  id: SymbolId,
  name: Text,
  shape: Text,
  lines: Count,
  exported: Schema.Boolean,
  erased: Schema.optionalKey(Schema.Boolean),
}).check(Schema.makeFilter(({ id, path }) => id.slice(0, id.lastIndexOf("#")) === path));

export const ImportEdge = Schema.Struct({
  ...Span.fields,
  id: Text,
  specifier: Text,
  kind: Schema.Literals(["static", "dynamic", "reexport", "require"]),
  typeOnly: Schema.Boolean,
  erased: Schema.Boolean,
  to: Schema.NullOr(Path),
  external: Schema.Boolean,
}).check(Schema.makeFilter(({ to, external }) => !external || to === null));

export const PackageNode = Schema.Struct({
  id: Text,
  root: Schema.Union([Schema.Literal("."), Path]),
  manifest: Path,
  entries: Schema.Array(Path),
  dependencies: Schema.Array(Text),
  runtimeDependencies: Schema.Array(Text),
  devDependencies: Schema.Array(Text),
  isPrivateHost: Schema.Boolean,
});

const Total = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const FunctionComplexity = Schema.Struct({
  name: Text,
  line: Count,
  endLine: Count,
  lines: Count,
  branches: Total,
  maxDepth: Total,
  weightedNesting: Total,
  awaits: Total,
  awaitsInBranches: Total,
  broadCatches: Total,
  messageSwitches: Total,
});
export const FileFacts = Schema.Struct({
  complexity: Schema.Array(FunctionComplexity),
  path: Path,
  language: Schema.Literals(["typescript", "python", "rust"]),
  lines: Count,
  symbols: Schema.Array(SymbolRef),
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
}).check(
  Schema.makeFilter(({ file, sites, exports }) =>
    [...sites, ...exports].every((item) => item.path === file.path),
  ),
);
