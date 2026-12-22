import type { FileQueries } from "./file-queries.ts";
import { fingerprint } from "../../snapshot/index.ts";
import { Effect, Schema } from "effect";
import { Text } from "../syntax/file-schema.ts";
import { GraphDecodeError, GraphParseError } from "../syntax/errors.ts";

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
  const entries = Object.entries(data);
  return entries
    .filter(([key]) => Object.hasOwn(Dependencies, key))
    .flatMap(([, table]) => Object.keys(table));
}
type Target = string | null | readonly Target[] | { readonly [key: string]: Target };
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
  private: Schema.optionalKey(Schema.Boolean),
  bin: Schema.optionalKey(Schema.Union([Text, Schema.Record(Text, Text)])),
  workspaces: Schema.optionalKey(
    Schema.Union([List, Schema.Struct({ packages: Schema.optionalKey(List) })]),
  ),
  exports: Schema.optionalKey(Target),
  main: Schema.optionalKey(Target),
  module: Schema.optionalKey(Target),
  types: Schema.optionalKey(Target),
});
const Workspace = Schema.Struct({ ...Dependencies, members: Schema.optionalKey(List) });
const Location = Schema.Struct({ path: Schema.optionalKey(Text), name: Schema.optionalKey(Text) });
const Targets = Schema.optionalKey(Schema.Array(Location));
const CargoPackage = Schema.Struct({
  ...Dependencies,
  package: Schema.optionalKey(Schema.Struct({ name: Schema.optionalKey(Text) })),
  workspace: Schema.optionalKey(Workspace),
  bin: Targets,
  example: Targets,
  test: Targets,
  bench: Targets,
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
  const members = targets(data.workspaces);
  const entries =
    data.exports === undefined
      ? [data.main, data.module, data.types].flatMap(targets)
      : targets(data.exports);
  const exports = publicExports(data.exports);
  const manifestDependencies = Object.keys(data.dependencies ?? {});
  const peerDependencies = Object.keys(data.peerDependencies ?? {});
  const optionalDependencies = Object.keys(data.optionalDependencies ?? {});
  return {
    name: data.name,
    ...(exports && { exports }),
    bin: targets(data.bin),
    manifestDependencies,
    peerDependencies,
    optionalDependencies,
    members,
    entries,
    dependencies: dependencies(data),
    runtimeDependencies: [...manifestDependencies, ...peerDependencies, ...optionalDependencies],
    devDependencies: Object.keys(data.devDependencies ?? {}),
    private: data.private === true,
    workspaces: data.workspaces !== undefined,
  };
}

function tomlDependencies(data: typeof DependencyMap.Type, extra: readonly string[] = []) {
  return {
    dependencies: [...extra, ...dependencies(data)],
    runtimeDependencies: [...extra, ...Object.keys(data.dependencies ?? {})],
    devDependencies: Object.keys(data["dev-dependencies"] ?? {}),
  };
}

function cargoTargets(data: typeof CargoPackage.Type) {
  const all = [data.bin, data.example, data.test, data.bench].flatMap((group) => group ?? []);
  return {
    crateName: data.lib?.name ?? data.package?.name,
    tests: (data.test ?? []).flatMap((t) => targets(t.path)),
    explicit: [...targets(data.lib?.path), ...all.flatMap((t) => targets(t.path))],
  };
}
function cargoPackage(data: typeof CargoPackage.Type) {
  const name = data.package?.name;
  const library = data.lib?.path ?? (name ? "src/lib.rs" : undefined);
  const declared = cargoTargets(data);
  const entries = [...targets(library), ...declared.explicit, ...(name ? ["src/main.rs"] : [])];
  return {
    name,
    members: data.workspace?.members ?? [],
    library,
    ...declared,
    virtual: !data.package && !!data.workspace,
    buildDependencies: Object.keys(data["build-dependencies"] ?? {}),
    entries,
    ...tomlDependencies(data),
    private: false,
    workspaces: false,
  };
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
    ...tomlDependencies(poetry ?? {}, deps),
    private: false,
    workspaces: false,
  };
}

function publicExports(value: Target | undefined) {
  if (value === undefined) return undefined;
  if (isMapping(value) && Object.keys(value).some((key) => key.startsWith(".")))
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, targets(entry)]));
  return { ".": targets(value) };
}

export const Exports = Schema.Struct({ exports: Schema.optionalKey(Target) });

export function metadata<T>(
  path: string,
  source: string,
  schema: Schema.ConstraintDecoder<T>,
  jsonc = false,
) {
  const decode = Schema.decodeUnknownEffect(schema);
  return Effect.try({
    try: (): unknown => {
      if (jsonc) return Bun.JSONC.parse(source);
      if (path.endsWith(".toml")) return Bun.TOML.parse(source);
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

type Manifest = ReturnType<typeof cargoPackage | typeof nodePackage | typeof pythonPackage>;
export function describe(
  path: string,
  source: string,
): Effect.Effect<Manifest, GraphDecodeError | GraphParseError> {
  if (path.endsWith("pyproject.toml"))
    return Effect.map(metadata(path, source, PythonPackage), pythonPackage);
  if (path.endsWith("Cargo.toml"))
    return Effect.map(metadata(path, source, CargoPackage), cargoPackage);
  return Effect.map(metadata(path, source, NodePackage), nodePackage);
}

function substitute(pattern: string, name: string) {
  const star = pattern.indexOf("*");
  if (star === -1) return pattern === name ? "" : null;
  const suffix = pattern.slice(star + 1);
  if (!name.startsWith(pattern.slice(0, star)) || !name.endsWith(suffix)) return null;
  if (name.length < pattern.length - 1) return null;
  return name.slice(star, name.length - suffix.length);
}

export function mapping(paths: Record<string, Target>, name: string) {
  const keys = Object.keys(paths).sort(
    (a, b) => b.replace(/\*.*/u, "").length - a.replace(/\*.*/u, "").length,
  );
  if (Object.hasOwn(paths, name)) return targets(paths[name]);
  for (const pattern of keys) {
    const part = substitute(pattern, name);
    if (part !== null) return targets(paths[pattern]).map((path) => path.replace("*", () => part));
  }
  return null;
}

function isMapping(value: Target | undefined): value is Record<string, Target> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function exportPaths(value: Target | undefined, subpath: string) {
  if (!isMapping(value) || !Object.keys(value).some((key) => key.startsWith("."))) return null;
  return mapping(value, subpath ? "./" + subpath : ".") ?? [];
}

const ObjectData = Schema.Record(Schema.String, Schema.Json);
function withoutVersion(data: typeof ObjectData.Type) {
  const { version, ...rest } = data;
  return typeof version === "string" ? rest : data;
}
export const nodeMetadata = Effect.fnUntraced(function* ({
  path,
  graph,
}: {
  path: string;
  graph: Pick<FileQueries, "source">;
}) {
  if (!/(^|\/)(package\.json|bun\.lock)$/u.test(path)) return;
  const { value: text } = yield* graph.source(path);
  if (!text) return;
  const lock = path.endsWith("bun.lock");
  const data = yield* metadata(path, text, ObjectData, lock).pipe(Effect.orElseSucceed(() => null));
  if (!data) return;
  if (!lock) return { data, resolution: fingerprint(withoutVersion(data)) };
  const workspaces = Schema.decodeUnknownOption(Schema.Record(Schema.String, ObjectData))(
    data.workspaces,
  );
  if (workspaces._tag === "None") return { data, resolution: fingerprint(data) };
  const entries = Object.entries(workspaces.value).map(([name, info]) => [
    name,
    withoutVersion(info),
  ]);
  return { data, resolution: fingerprint({ ...data, workspaces: Object.fromEntries(entries) }) };
});
