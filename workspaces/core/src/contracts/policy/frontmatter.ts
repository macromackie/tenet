import { Effect, Schema, SchemaGetter } from "effect";
import { invalid } from "./errors.ts";

import { Governs } from "./scope.ts";
import { Argv, ContractId, decode, Predecessors, Relative, Text } from "./policy-values.ts";

function countKeys(value: Schema.Json): number {
  if (!value || typeof value !== "object") return 0;
  const children: Schema.Json[] = Object.values(value);
  return children.reduce<number>(
    (n, v) => n + countKeys(v),
    Array.isArray(value) ? 0 : children.length,
  );
}

// Mapping separators inside a block belong to its text. Bun handles folding and chomping.
function blockEnd(source: string, start: number) {
  const header = /[|>]-?[ \t]*(?:#[^\n]*)?(?:\n|$)/uy;
  header.lastIndex = start;
  if (!header.test(source)) return null;
  const prefix = source.slice(source.lastIndexOf("\n", start) + 1, start);
  const indent = /^ *(?:- +)*(?=\S)/u.exec(prefix)?.[0].length ?? prefix.indexOf("-");
  let offset = header.lastIndex;
  const line = /( *)([^\n]*)(?:\n|$)/uy;
  while (offset < source.length) {
    line.lastIndex = offset;
    const match = line.exec(source);
    if (!match || (match[2] && (match[1]?.length ?? 0) <= indent)) break;
    offset = line.lastIndex;
  }
  return offset;
}

function tokenAt(tokens: RegExp[], source: string, offset: number) {
  for (const pattern of tokens) {
    pattern.lastIndex = offset;
    const match = pattern.exec(source);
    if (match) return match[0];
  }
  return null;
}

// Quotes only open a quoted scalar at its start. In a plain scalar they are literal.
function mappingKeys(source: string) {
  const punctuation = /\s+|#[^\n]*|[[\]{},:]|-(?=\s)/uy;
  const quoted = /"(?:\\.|[^"\\\n])*"|'(?:''|[^'\n])*'/uy;
  const plain = /[^\n,[\]{}]+?(?=$|[\n,[\]{}]|[ \t]#|:(?=\s|$|[[\]{},]))/uy;
  let offset = 0;
  const tokens = [punctuation, quoted, plain];
  let keys = 0;
  while (offset < source.length) {
    if (source[offset] === "|" || source[offset] === ">") {
      const end = blockEnd(source, offset);
      if (end === null) return null;
      offset = end;
      continue;
    }
    const token = tokenAt(tokens, source, offset);
    if (!token || /^[&*!|>]/u.test(token)) return null;
    if (token === ":") keys++;
    offset += token.length;
  }
  return keys;
}

export function parseYaml(source: string) {
  return Effect.try({
    try: (): unknown => Bun.YAML.parse(source),
    catch: (cause) => invalid(String(cause), cause),
  });
}

// Bun overwrites duplicates. Without aliases each mapping separator must survive
// decoding as a distinct entry, including entries in nested flow mappings.
export const yaml = Effect.fnUntraced(function* (source: string) {
  const keys = mappingKeys(source);
  if (keys === null) return yield* invalid("Unsupported YAML scalar");
  const raw = yield* parseYaml(source);
  const data = yield* decode(Schema.Json, raw);
  if (countKeys(data) !== keys) return yield* invalid("Duplicate YAML key or unsupported mapping");
  return data;
});

function words(value: string) {
  const args: string[] = [];
  const tokens = /\s+|(?:[^\s"'\\]|"[^"]*"|'[^']*')+/guy;
  let offset = 0;
  for (const match of value.matchAll(tokens)) {
    offset += match[0].length;
    if (match[0].trim()) args.push(match[0].replace(/"([^"]*)"|'([^']*)'/gu, "$1$2"));
  }
  if (offset !== value.length) return [];
  return args;
}

const Command = Schema.Union([Text, Argv]);
const Check = Schema.Union([Command, Schema.Struct({ command: Command })]).pipe(
  Schema.decodeTo(Argv, {
    decode: SchemaGetter.transformEffect((input) => {
      const raw = typeof input === "object" && "command" in input ? input.command : input;
      return Schema.decodeUnknownEffect(Argv)(typeof raw === "string" ? words(raw) : raw).pipe(
        Effect.mapError((error) => error.issue),
      );
    }),
    encode: SchemaGetter.transform((argv) => argv),
  }),
);
export const ArchitecturalRole = Schema.Literals([
  "handler",
  "store",
  "component",
  "command",
  "machine",
  "boundary",
  "function",
  "package",
]);
export type ArchitecturalRole = typeof ArchitecturalRole.Type;

export const Kind = Schema.Literals(["function", "machine", "boundary", "package"]);
const Shape = Schema.Literals([...Kind.literals, "class", "interface", "type", "const"]);
const NamedExample = Schema.Struct({
  path: Relative,
  export: Text,
  shape: Shape,
  role: Schema.optionalKey(ArchitecturalRole),
});
export const ExampleSpec = Schema.Union([
  NamedExample,
  Schema.Struct({ path: Relative, export: Schema.Null, shape: Schema.Null }),
]);
export type ExampleSpec = typeof ExampleSpec.Type;
const EntryPaths = Schema.optionalKey(
  Schema.Array(
    Relative.check(
      Schema.makeFilter(
        (path) =>
          (path.trim() === path && !/^!|[*?{}[\]]/u.test(path)) || "Expected a literal entry path",
      ),
    ),
  ).check(Schema.isUnique()),
);

export const Entries = Schema.Struct({
  capabilities: EntryPaths,
  runtime: EntryPaths,
  external: EntryPaths,
  build: EntryPaths,
}).check(
  Schema.makeFilter((entries) => {
    const paths = Object.values(entries).flat();
    return new Set(paths).size === paths.length || "Contradictory entry declarations";
  }),
);

const Frontmatter = Schema.Struct({
  entries: Schema.optionalKey(Entries),
  id: ContractId,
  owner: Text,
  kind: Kind,
  governs: Governs,
  scopes: Schema.optionalKey(Schema.Record(Text, Governs)),
  topology: Schema.optionalKey(Relative),
  checks: Schema.optionalKey(Schema.Record(Text, Check)),
  replaces: Schema.optionalKey(Schema.Record(Text, Predecessors)),
  example: Schema.optionalKey(Schema.Union([Relative, NamedExample])),
});
type Frontmatter = typeof Frontmatter.Type;

export const frontmatter = Effect.fn("tenet.contracts.frontmatter")(function* (source: string) {
  const { checks, scopes, replaces, example, ...metadata } = yield* decode(
    Frontmatter,
    yield* yaml(source),
  );
  const spec = typeof example === "string" ? { path: example, export: null, shape: null } : example;
  return {
    ...metadata,
    example: spec?.path ?? null,
    exampleSpec: spec ?? null,
    scopes: new Map(Object.entries(scopes ?? {})),
    checks: new Map(Object.entries(checks ?? {})),
    replaces: new Map(Object.entries(replaces ?? {})),
  };
});
