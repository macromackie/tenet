import { Effect, Schema } from "effect";
import { posix } from "node:path";
import type { PackageNode } from "../../graph/index.ts";
import type { Inspection } from "../inspection.ts";

const text = Schema.NonEmptyString;
const versions = Schema.Record(text, text);
const Metadata = Schema.Struct({
  name: Schema.optionalKey(text),
  version: Schema.optionalKey(text),
  dependencies: Schema.optionalKey(versions),
  peerDependencies: Schema.optionalKey(versions),
  optionalPeers: Schema.optionalKey(Schema.Array(text)),
  peerDependenciesMeta: Schema.optionalKey(
    Schema.Record(text, Schema.Struct({ optional: Schema.optionalKey(Schema.Boolean) })),
  ),
});
type Metadata = typeof Metadata.Type;
const Lock = Schema.Struct({ packages: Schema.Record(Schema.String, Schema.Unknown) });
type Lock = typeof Lock.Type;
const decode = Schema.decodeUnknownOption(Metadata);
const tuple = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));

function* ancestors(root: string) {
  for (let dir = root; ; dir = posix.dirname(dir)) {
    yield dir;
    if (dir === ".") return;
  }
}

function bunPackage(packages: Lock["packages"], owner: PackageNode, name: string) {
  const key = owner.id + "/" + name;
  const row = tuple(packages[key] ?? packages[name]);
  if (row._tag === "None") return;
  const [id, , value] = row.value;
  if (typeof id !== "string" || !id.startsWith(name + "@")) return;
  const info = decode(value);
  return info._tag === "Some" ? { ...info.value, version: id.slice(name.length + 1) } : undefined;
}

function npmPackage(packages: Lock["packages"], root: string, owner: PackageNode, name: string) {
  for (const dir of ancestors(posix.relative(root, owner.root) || ".")) {
    const path = posix.join(dir, "node_modules", name);
    if (!Object.hasOwn(packages, path)) continue;
    const info = decode(packages[path]);
    if (info._tag === "Some") return info.value;
    return;
  }
  return;
}

function read<A>(check: Inspection, path: string, schema: Schema.ConstraintDecoder<A>) {
  return check.text(path).pipe(
    Effect.flatMap((source) => Effect.try((): unknown => Bun.JSONC.parse(source ?? ""))),
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.catch(() => {
      check.gaps.add(path + ": unavailable dependency metadata");
      return Effect.succeed(null);
    }),
  );
}

function installations(check: Inspection) {
  const { snapshot } = check.ctx;
  const locks = new Map<string, Lock | null>();
  return Effect.fnUntraced(function* (owner: PackageNode, name: string) {
    for (const dir of ancestors(owner.root)) {
      const path = posix.join(dir, "node_modules", name, "package.json");
      if (snapshot.file(path)) return yield* read(check, path, Metadata);
    }
    for (const dir of ancestors(owner.root)) {
      for (const file of ["bun.lock", "package-lock.json"]) {
        const path = posix.join(dir, file);
        if (!snapshot.file(path)) continue;
        if (!locks.has(path)) locks.set(path, yield* read(check, path, Lock));
        const lock = locks.get(path);
        if (!lock) return null;
        const record =
          file === "bun.lock"
            ? bunPackage(lock.packages, owner, name)
            : npmPackage(lock.packages, dir, owner, name);
        return record ?? null;
      }
    }
    return;
  });
}

function compatible(
  name: string,
  installed: Metadata | null | undefined,
  range: string | undefined,
) {
  if (!installed?.version || !range || (installed.name && installed.name !== name)) return false;
  if (!/^(?:[~^<>=v\s]*[\dxX*])/u.test(range)) return false;
  return Bun.semver.satisfies(installed.version, range);
}

function requiredPeers(info: Metadata, unused: readonly string[]) {
  return Object.entries(info.peerDependencies ?? {}).filter(
    ([peer]) =>
      unused.includes(peer) &&
      !info.optionalPeers?.includes(peer) &&
      !info.peerDependenciesMeta?.[peer]?.optional,
  );
}

type PeerUse = { consumer: string; range: string; status: "required" | "unresolved" };
type Ranges = Readonly<Record<string, string>>;

function status(
  name: string,
  consumer: Metadata,
  peer: string,
  provider: Metadata | null | undefined,
  range: string,
  ranges: Ranges,
): PeerUse {
  const verified =
    compatible(name, consumer, ranges[name]) &&
    compatible(peer, provider, ranges[peer]) &&
    compatible(peer, provider, range);
  return { consumer: name, range, status: verified ? "required" : "unresolved" };
}

export function peerDemand(check: Inspection) {
  const installed = installations(check);
  return Effect.fnUntraced(function* (owner: PackageNode, consumed: Set<string>, unused: string[]) {
    const peers = new Map<string, PeerUse>();
    const declared = yield* read(check, owner.manifest, Metadata);
    if (!declared) return;
    const ranges = declared.dependencies ?? {};
    const imports = owner.manifestDependencies.filter(
      (name) => consumed.has(name) && !ranges[name]?.startsWith("workspace:"),
    );
    for (const name of imports) {
      const consumer = yield* installed(owner, name);
      if (consumer === null) {
        check.gaps.add(owner.manifest + ": unresolved installed consumer " + name);
        return;
      }
      if (!consumer) continue;
      for (const [peer, range] of requiredPeers(consumer, unused)) {
        const provider = yield* installed(owner, peer);
        const use = status(name, consumer, peer, provider, range, ranges);
        if (use.status === "unresolved")
          check.gaps.add(
            `${owner.manifest}: unresolved required peer ${peer} of ${name} (${range})`,
          );
        peers.set(peer, use);
      }
    }
    return peers;
  });
}
