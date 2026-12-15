import { Effect, Schema } from "effect";
import { Text } from "./decode.ts";
import { GraphDecodeError, GraphParseError } from "./errors.ts";

const Table = Schema.Record(Text, Schema.Unknown);
const List = Schema.Array(Text);
const Dependencies = {
  dependencies: Schema.optionalKey(Table),
  devDependencies: Schema.optionalKey(Table),
  peerDependencies: Schema.optionalKey(Table),
  optionalDependencies: Schema.optionalKey(Table),
  "dev-dependencies": Schema.optionalKey(Table),
  "build-dependencies": Schema.optionalKey(Table),
};

const DependencyMap = Schema.Struct(Dependencies);
function dependencies(data: typeof DependencyMap.Type) {
  const tables = [
    data.dependencies,
    data.devDependencies,
    data.peerDependencies,
    data.optionalDependencies,
    data["dev-dependencies"],
    data["build-dependencies"],
  ];
  return tables.flatMap((table) => Object.keys(table ?? {}));
}
export type Target = string | null | readonly Target[] | { readonly [key: string]: Target };
const Target: Schema.Codec<Target> = Schema.suspend(() =>
  Schema.Union([Text, Schema.Null, Schema.Array(Target), Schema.Record(Text, Target)]),
);
export function targets(value: Target | undefined): string[] {
  if (typeof value === "string") return [value];
  if (value == null) return [];
  return Object.values(value).flatMap(targets);
}

const NodePackage = Schema.Struct({
  ...Dependencies,
  name: Schema.optionalKey(Text),
  workspaces: Schema.optionalKey(
    Schema.Union([List, Schema.Struct({ packages: Schema.optionalKey(List) })]),
  ),
  exports: Schema.optionalKey(Target),
  main: Schema.optionalKey(Target),
  module: Schema.optionalKey(Target),
  types: Schema.optionalKey(Target),
});
const Workspace = Schema.Struct({ ...Dependencies, members: Schema.optionalKey(List) });
const Location = Schema.Struct({ path: Schema.optionalKey(Text) });
const CargoPackage = Schema.Struct({
  ...Dependencies,
  package: Schema.optionalKey(Schema.Struct({ name: Schema.optionalKey(Text) })),
  workspace: Schema.optionalKey(Workspace),
  bin: Schema.optionalKey(Schema.Array(Location)),
  lib: Schema.optionalKey(Location),
});
const Poetry = Schema.Struct({ ...Dependencies, name: Schema.optionalKey(Text) });
const Project = Schema.Struct({
  name: Schema.optionalKey(Text),
  dependencies: Schema.optionalKey(Schema.Array(Text.check(Schema.isPattern(/^\s*[\w.-]+/u)))),
  scripts: Schema.optionalKey(Schema.Record(Text, Text.check(Schema.isPattern(/^[^:]+/u)))),
});
const PythonPackage = Schema.Struct({
  project: Schema.optionalKey(Project),
  tool: Schema.optionalKey(Schema.Struct({ poetry: Schema.optionalKey(Poetry) })),
});

function nodePackage(data: typeof NodePackage.Type) {
  const workspace = data.workspaces ?? [];
  const members: readonly string[] = Array.isArray(workspace)
    ? workspace
    : ("packages" in workspace && workspace.packages) || [];
  const entries = [data.exports, data.main, data.module, data.types].flatMap(targets);
  return { name: data.name, members, entries, dependencies: dependencies(data) };
}

function cargoPackage(data: typeof CargoPackage.Type) {
  const name = data.package?.name;
  const entries = targets(data.lib?.path);
  for (const bin of data.bin ?? []) entries.push(...targets(bin.path));
  if (name && !entries.length) entries.push("src/lib.rs", "src/main.rs");
  const deps = [...dependencies(data), ...dependencies(data.workspace ?? {})];
  return { name, members: data.workspace?.members ?? [], entries, dependencies: deps };
}

function pythonPackage({ project, tool }: typeof PythonPackage.Type) {
  const poetry = tool?.poetry;
  const deps = (project?.dependencies ?? []).map((dep) => dep.trim().replace(/[^\w.-].*$/u, ""));
  const entries = Object.values(project?.scripts ?? {}).map(
    (script) => script.replace(/:.*$/u, "").replaceAll(".", "/") + ".py",
  );
  return {
    name: project?.name ?? poetry?.name,
    members: [],
    entries,
    dependencies: [...deps, ...dependencies(poetry ?? {})],
  };
}

export const CompilerOptions = Schema.Struct({
  extends: Schema.optionalKey(Schema.Unknown),
  compilerOptions: Schema.optionalKey(
    Schema.Struct({
      moduleDetection: Schema.optionalKey(Schema.String),
      baseUrl: Schema.optionalKey(Text),
      paths: Schema.optionalKey(Schema.Record(Text, List)),
    }),
  ),
});
export const Exports = Schema.Struct({ exports: Schema.optionalKey(Target) });

export function metadata<T>(path: string, source: string, schema: Schema.ConstraintDecoder<T>) {
  const decode = Schema.decodeUnknownEffect(schema);
  return Effect.try({
    try: (): unknown => {
      if (path.endsWith(".toml")) return Bun.TOML.parse(source);
      if (path.endsWith("tsconfig.json")) return Bun.JSONC.parse(source);
      return JSON.parse(source);
    },
    catch: (cause) => new GraphParseError({ message: path + ": invalid configuration", cause }),
  }).pipe(
    Effect.flatMap((data) =>
      decode(data).pipe(
        Effect.mapError(
          (cause) => new GraphDecodeError({ message: path + ": invalid package metadata", cause }),
        ),
      ),
    ),
  );
}

export function describe(path: string, source: string) {
  if (path.endsWith("pyproject.toml"))
    return Effect.map(metadata(path, source, PythonPackage), pythonPackage);
  if (path.endsWith("Cargo.toml"))
    return Effect.map(metadata(path, source, CargoPackage), cargoPackage);
  return Effect.map(metadata(path, source, NodePackage), nodePackage);
}
