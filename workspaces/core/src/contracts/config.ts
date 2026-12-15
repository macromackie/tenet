import { Effect, Schema } from "effect";
import { Hazard } from "./hazards.ts";
import { ContractConfigError } from "./errors.ts";
import { decode, distinctIds, unique } from "./validate.ts";

export const PackId = Schema.Literals(["universal@1", "typescript@1", "python@1", "rust@1"]);
export type PackId = typeof PackId.Type;
export const Config = Schema.Struct({
  version: Schema.Literal(1),
  pack: Schema.Struct({ use: Schema.Array(PackId).check(Schema.isUnique()) }),
  policy: Schema.Struct({ profile: Schema.Literal("strict") }),
  hazard: Schema.Array(Hazard)
    .check(Schema.makeFilter(distinctIds))
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
});
export type Config = typeof Config.Type;

// All schema keys are simple identifiers, even when quoted. Hide multiline values
// and comments before looking for assignments and table headers.
const checkKeys = Effect.fnUntraced(function* (source: string) {
  const seen = new Set<string>();
  let section = "";
  let hazards = 0;
  const tokens =
    /"""(?:\\[\s\S]|(?!""")[\s\S])*"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'[^']*'|#[^\n]*/gu;
  const plain = source.replace(tokens, (token) =>
    /^["'][\w-]+["']$/u.test(token) ? token.slice(1, -1) : "",
  );
  for (const raw of plain.split("\n")) {
    const line = raw.replaceAll(/\s/gu, "");
    if (line === "[[hazard]]") {
      section = "hazard." + ++hazards + ".";
      continue;
    }
    const table = /^\[([\w.-]+)\]$/u.exec(line)?.[1];
    if (table) {
      const name = table === "hazard.tests" ? "hazard." + hazards + ".tests" : table;
      yield* unique(seen, name, "TOML table");
      section = name + ".";
      continue;
    }
    for (const match of line.matchAll(/(?:^|[{,])([\w.-]+)=/gu)) {
      yield* unique(seen, section + match[1], "TOML key");
    }
  }
});

function configError(cause: unknown) {
  return new ContractConfigError({ message: `Invalid tenet.toml: ${String(cause)}`, cause });
}

export const parseConfig = Effect.fn("tenet.contracts.parseConfig")(function* (source: string) {
  yield* decode(Schema.String, source).pipe(Effect.mapError(configError));
  yield* checkKeys(source).pipe(Effect.mapError(configError));
  const raw = yield* Effect.try({ try: (): unknown => Bun.TOML.parse(source), catch: configError });
  return yield* decode(Config, raw).pipe(Effect.mapError(configError));
});
