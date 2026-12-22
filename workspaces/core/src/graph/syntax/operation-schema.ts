import { Schema } from "effect";
import { Text, Path, Span, FileFacts } from "./file-schema.ts";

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
export type OperationRef = typeof OperationRef.Type;

const Invocation = Schema.Struct({
  ...Span.fields,
  targetPath: Schema.NullOr(Path),
  symbol: Text,
});

export const ExportOrigin = Schema.Struct({
  ...Span.fields,
  sourceModule: Schema.optionalKey(Text),
  summary: Schema.optionalKey(Schema.Literals(["schema", "wrapper", "component", "story"])),
  sqlite: Schema.optionalKey(Schema.Array(Text)),
  factory: Schema.optionalKey(Schema.Boolean),
  localName: Text,
  exportedName: Text,
  sourcePath: Schema.NullOr(Path),
  sourceName: Schema.NullOr(Text),
  wildcard: Schema.Boolean,
  typeOnly: Schema.Boolean,
}).check(
  Schema.makeFilter(({ sourcePath, sourceModule, sourceName }) => {
    if (sourcePath && sourceModule) return "Conflicting export origins";
    return !(sourcePath || sourceModule) || sourceName !== null;
  }),
);
export type ExportOrigin = typeof ExportOrigin.Type;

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
export type FileOperations = typeof FileOperations.Type;

export const Site = Schema.Struct({
  callback: Schema.optionalKey(Schema.Struct({ path: Path, name: Text, slot: Text })),
  ...operation,
  owner: Text,
  targetPath: Schema.NullOr(Path),
  symbol: Schema.NullOr(Text),
  factory: Schema.Boolean,
});
export type Site = typeof Site.Type;

export const Local = Schema.Struct({
  path: Path,
  language: FileFacts.fields.language,
  sites: Schema.Array(Site),
  exports: Schema.Array(ExportOrigin),
  operationGaps: Schema.Array(Text),
  dataExports: Schema.Array(Text),
  dataChecks: Schema.Array(
    Schema.Struct({
      path: Path,
      name: Text,
      gap: Text,
      exported: Schema.optionalKey(Text),
      deferred: Schema.optionalKey(Schema.Literal(true)),
      expects: Schema.optionalKey(Schema.Literals(["data", "schema", "wrapper", "component"])),
    }),
  ),
}).check(
  Schema.makeFilter(
    ({ path, sites, exports }) =>
      sites.every((item) => item.path === path) && exports.every((item) => item.path === path),
  ),
);
export type Local = typeof Local.Type;

export type DataCheck = Local["dataChecks"][number];
