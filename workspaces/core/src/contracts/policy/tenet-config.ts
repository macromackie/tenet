import { Effect, Option, Schema } from "effect";
import { GeneratedPath } from "../../snapshot/index.ts";
import { GlobPattern, governed, included } from "./scope.ts";
import { Hazard } from "./hazards.ts";
import { ContractConfigError } from "./errors.ts";
import { decode, distinctIds, unique } from "./policy-values.ts";

export const PackId = Schema.Literals([
  "universal@1",
  "universal@2",
  "universal@3",
  "typescript@1",
  "typescript@2",
  "python@1",
  "rust@1",
]);
export type PackId = typeof PackId.Type;

const parents = new Map<PackId, PackId>([
  ["universal@2", "universal@1"],
  ["universal@3", "universal@2"],
  ["typescript@2", "typescript@1"],
]);

export function ancestors(id: PackId): PackId[] {
  const parent = parents.get(id);
  return parent ? [...ancestors(parent), parent] : [];
}

export function effectivePacks(use: readonly PackId[]) {
  return use.flatMap((id) => [...ancestors(id), id]);
}

const Selection = Schema.Array(PackId).check(
  Schema.makeFilter((use) => {
    const packs = effectivePacks(use);
    return new Set(packs).size === packs.length || "Select only one version of each pack";
  }),
);

const Patterns = Schema.optionalKey(
  Schema.Array(GlobPattern).check(
    Schema.isMinLength(1),
    Schema.isUnique(),
    Schema.makeFilter((patterns) => patterns.every(included) || "Role globs must be positive"),
  ),
);
export function generatedSource(pattern: string) {
  return !/[*?{[]/u.test(pattern) && /\.(?:[cm]?[jt]s|[jt]sx)$/u.test(pattern);
}

const Generated = Schema.String.check(
  Schema.makeFilter(
    (path) =>
      !generatedSource(path.replace(/(?:\/(?:\.)?)+$/u, "")) ||
      Schema.is(GeneratedPath)(path) ||
      "Invalid generated source path " + path,
  ),
).pipe(Schema.decodeTo(GlobPattern));

const roles = Schema.Struct({
  production: Patterns,
  test: Patterns,
  story: Patterns,
  tooling: Patterns,
  generated: Schema.optionalKey(
    Schema.Array(Generated).check(
      Schema.isMinLength(1),
      Schema.isUnique(),
      Schema.makeFilter((patterns) => patterns.every(included) || "Role globs must be positive"),
    ),
  ),
  config: Patterns,
});
type RoleOverrides = typeof roles.Type;
export function explicitRoles(overrides: RoleOverrides = {}) {
  const matchers = Role.literals.flatMap((role) => {
    const governs = overrides[role];
    return governs ? [{ role, matches: governed({ root: "", governs }) }] : [];
  });
  return (path: string) => matchers.filter((m) => m.matches(path)).map((m) => m.role);
}
const Role = Schema.Literals(["production", "test", "story", "tooling", "generated", "config"]);
const RoleOverrides = roles.check(
  Schema.makeFilter((table) => {
    const patterns = Object.values(table).flat();
    const matches = explicitRoles(table);
    return (
      (new Set(patterns).size === patterns.length &&
        patterns.every((p) => /[*?{[]/u.test(p) || matches(p).length < 2)) ||
      "Conflicting explicit roles"
    );
  }),
);
const FilenameRole = Schema.Literals(["schemas", "constants", "errors", "types"]);
const FilenameRoles = Schema.Array(FilenameRole).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(FilenameRole.literals.length),
  Schema.isUnique(),
);
export const Config = Schema.Struct({
  version: Schema.Literal(1),
  pack: Schema.Struct({ use: Selection }),
  policy: Schema.Struct({
    profile: Schema.Literal("strict"),
    filenameRoles: Schema.optionalKey(FilenameRoles),
  }),
  roles: Schema.optionalKey(RoleOverrides),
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
  return new ContractConfigError({
    path: "tenet.toml",
    message: `Invalid tenet.toml: ${String(cause)}`,
    cause,
  });
}

const readConfig = Effect.fnUntraced(function* (source: string) {
  yield* decode(Schema.String, source).pipe(Effect.mapError(configError));
  yield* checkKeys(source).pipe(Effect.mapError(configError));
  return yield* Effect.try({ try: (): unknown => Bun.TOML.parse(source), catch: configError });
});

export const parseConfig = Effect.fn("tenet.contracts.parseConfig")(function* (source: string) {
  return yield* decode(Config, yield* readConfig(source)).pipe(Effect.mapError(configError));
});

const ConfigInspection = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("absent") }),
  Schema.Struct({ kind: Schema.Literal("current"), config: Config }),
  Schema.Struct({ kind: Schema.Literal("legacy"), sections: Schema.Array(Schema.String) }),
]);
type ConfigInspection = typeof ConfigInspection.Type;

const LegacyConfig = Schema.Struct({
  budget: Schema.Record(Schema.String, Schema.Unknown),
  pack: Schema.optionalKey(Schema.Struct({ use: Schema.Array(Schema.String) })),
});

export const inspectConfig = Effect.fn("tenet.contracts.inspectConfig")(function* (
  source: string | null,
): Effect.fn.Return<ConfigInspection, ContractConfigError> {
  if (source === null) return { kind: "absent" };
  const raw = yield* readConfig(source);
  const legacy = Schema.decodeUnknownOption(LegacyConfig, { onExcessProperty: "error" })(raw);
  if (Option.isSome(legacy)) return { kind: "legacy", sections: Object.keys(legacy.value).sort() };
  return { kind: "current", config: yield* decode(Config, raw).pipe(Effect.mapError(configError)) };
});
