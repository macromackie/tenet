import { ExportOrigin, Site } from "../syntax/operation-schema.ts";
import { FunctionComplexity, SymbolRef, ImportEdge } from "../syntax/file-schema.ts";
import { SchemaAST, type Schema } from "effect";
import { ExportUsage, FunctionShape, ImportUsage, Parameter } from "../syntax/typescript-schema.ts";

type Row = Record<string, unknown>;
type Columns = {
  keys: readonly string[];
  local: boolean;
  parameters?: Columns;
};

function columns<T extends Record<string, Schema.Top>>(
  schema: { fields: T },
  ...include: (keyof T & string)[]
): Columns {
  const keys = Object.entries(schema.fields)
    .filter(([key, field]) => !SchemaAST.isOptional(field.ast) || include.includes(key))
    .map(([key]) => key);
  return { keys, local: keys[0] === "path" };
}

const complexity = columns(FunctionComplexity);
const symbols = columns(SymbolRef, "semanticKey", "erased");
const imports = columns(ImportEdge);
const resolved = columns(ImportEdge, "candidates");
const operations = { sites: columns(Site), exports: columns(ExportOrigin) };
const functions = { ...columns(FunctionShape), parameters: columns(Parameter) };
const tables = new Map<string, Record<string, Columns>>([
  ["syntax", { symbols, complexity, imports }],
  ["metrics", { symbols, complexity }],
  ["importSyntax", { imports }],
  ["moduleUsage", { imports: columns(ImportUsage), exports: columns(ExportUsage) }],
  ["typescriptLocal", { functions }],
  ["sites", operations],
  ["primitiveSites", operations],
]);

function record(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function array(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

// Each string appears literally on first use. Later references count only these
// string columns, in schema order, within the same sealed summary.
const shared = new Set([
  "owner",
  "kind",
  "target",
  "callee",
  "targetPath",
  "symbol",
  "shape",
  "name",
  "local",
  "imported",
  "specifier",
  "form",
  "exportedName",
  "localName",
]);

class Dictionary {
  private readonly indices = new Map<string, number>();
  private readonly names: string[] = [];

  encode(value: unknown) {
    if (typeof value !== "string") return value;
    const index = this.indices.get(value);
    if (index !== undefined) return index;
    this.indices.set(value, this.indices.size);
    return value;
  }

  decode(value: unknown) {
    if (typeof value === "number") return this.names[value];
    if (typeof value === "string") this.names.push(value);
    return value;
  }
}

type Context = { path: string; semanticPrefix: string; dictionary: Dictionary; reading: boolean };

// Rows with extra optional fields or different property order stay verbatim.
function matches(row: Row, layout: Columns, ctx: Context) {
  const fields = Object.keys(row);
  if (fields.length !== layout.keys.length || fields.some((k, i) => layout.keys[i] !== k))
    return false;
  if (layout.local && row.path !== ctx.path) return false;
  if (typeof row.id === "string" && !row.id.startsWith(ctx.path)) return false;
  return typeof row.semanticKey !== "string" || row.semanticKey.startsWith(ctx.semanticPrefix);
}

function cell(key: string, value: unknown, layout: Columns, ctx: Context): unknown {
  if (key === "parameters" && layout.parameters) return rows(value, layout.parameters, ctx);
  if (shared.has(key))
    return ctx.reading ? ctx.dictionary.decode(value) : ctx.dictionary.encode(value);
  if (typeof value !== "string") return value;
  if (key === "id") return ctx.reading ? ctx.path + value : value.slice(ctx.path.length);
  if (key === "semanticKey")
    return ctx.reading ? ctx.semanticPrefix + value : value.slice(ctx.semanticPrefix.length);
  return value;
}

function encode(row: unknown, layout: Columns, ctx: Context) {
  if (!record(row) || !matches(row, layout, ctx)) return row;
  const cells: unknown[] = [];
  for (const key of layout.keys) if (key !== "path") cells.push(cell(key, row[key], layout, ctx));
  return cells;
}

function decode(row: unknown, layout: Columns, ctx: Context) {
  if (!array(row)) return row;
  if (row.length !== layout.keys.length - Number(layout.local)) return row;
  const fields: Row = {};
  let index = 0;
  for (const key of layout.keys)
    fields[key] = key === "path" ? ctx.path : cell(key, row[index++], layout, ctx);
  return fields;
}

function rows(value: unknown, layout: Columns, ctx: Context): unknown {
  if (!array(value)) return value;
  const transform = ctx.reading ? decode : encode;
  return value.map((item) => transform(item, layout, ctx));
}

export function summaryRows(
  family: string,
  path: string,
  input: unknown,
  mode: "encode" | "decode",
): unknown {
  if (family === "imports" && array(input)) {
    return input.map((item) => transformSummary(family, path, item, mode));
  }
  return transformSummary(family, path, input, mode);
}

function transformSummary(family: string, path: string, input: unknown, mode: "encode" | "decode") {
  if (!record(input)) return input;
  const layout = tables.get(family);
  if (!layout && family !== "imports") return input;
  const ctx = {
    path,
    semanticPrefix: "[" + JSON.stringify(path) + ",",
    dictionary: new Dictionary(),
    reading: mode === "decode",
  };
  if (family === "imports") return { ...input, value: rows(input.value, resolved, ctx) };
  if (!layout || !record(input.value)) return input;
  const value = { ...input.value };
  for (const [name, columns] of Object.entries(layout)) {
    if (Object.hasOwn(value, name)) value[name] = rows(value[name], columns, ctx);
  }
  return { ...input, value };
}
