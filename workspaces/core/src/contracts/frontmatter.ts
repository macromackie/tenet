import { Effect, Schema, SchemaGetter } from "effect";
import { invalid } from "./errors.ts";
import { Governs } from "./scope.ts";
import { Argv, ContractId, decode, Predecessors, Relative, Text } from "./validate.ts";

function countKeys(value: Schema.Json): number {
  if (!value || typeof value !== "object") return 0;
  const children: Schema.Json[] = Object.values(value);
  return children.reduce<number>(
    (n, v) => n + countKeys(v),
    Array.isArray(value) ? 0 : children.length,
  );
}

// Quotes only open a quoted scalar at its start. In a plain scalar they are literal.
function mappingKeys(source: string) {
  const punctuation = /\s+|#[^\n]*|[[\]{},:]|-(?=\s)/uy;
  const quoted = /"(?:\\.|[^"\\\n])*"|'(?:''|[^'\n])*'/uy;
  const plain = /[^\n,[\]{}]+?(?=$|[\n,[\]{}]|[ \t]#|:(?=\s|$|[[\]{},]))/uy;
  let offset = 0;
  let keys = 0;
  while (offset < source.length) {
    punctuation.lastIndex = quoted.lastIndex = plain.lastIndex = offset;
    const token =
      punctuation.exec(source)?.[0] ?? quoted.exec(source)?.[0] ?? plain.exec(source)?.[0];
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
export const Kind = Schema.Literals(["function", "machine", "boundary", "package"]);
const Shape = Schema.Literals([...Kind.literals, "class", "interface", "type", "const"]);
const NamedExample = Schema.Struct({ path: Relative, export: Text, shape: Shape });
export const ExampleSpec = Schema.Union([
  NamedExample,
  Schema.Struct({ path: Relative, export: Schema.Null, shape: Schema.Null }),
]);
export type ExampleSpec = typeof ExampleSpec.Type;
export const Frontmatter = Schema.Struct({
  id: ContractId,
  owner: Text,
  kind: Kind,
  governs: Governs,
  topology: Schema.optionalKey(Relative),
  checks: Schema.optionalKey(Schema.Record(Text, Check)),
  replaces: Schema.optionalKey(Schema.Record(Text, Predecessors)),
  example: Schema.optionalKey(Schema.Union([Relative, NamedExample])),
});
export type Frontmatter = typeof Frontmatter.Type;

export const frontmatter = Effect.fn("tenet.contracts.frontmatter")(function* (source: string) {
  const { checks, replaces, example, ...metadata } = yield* decode(
    Frontmatter,
    yield* yaml(source),
  );
  const spec = typeof example === "string" ? { path: example, export: null, shape: null } : example;
  return {
    ...metadata,
    example: spec?.path ?? null,
    exampleSpec: spec ?? null,
    checks: new Map(Object.entries(checks ?? {})),
    replaces: new Map(Object.entries(replaces ?? {})),
  };
});
