import { dirname, join } from "node:path";
import { Context, Effect, Option, Schema } from "effect";
import {
  DerivedSummaryStore,
  fingerprint,
  type DerivedSummaryIdentity,
} from "../snapshot/index.ts";
import { ancestors, type Metadata } from "./metadata.ts";
import { hash, type Binary } from "./identity.ts";
import { installationStamp, stamp } from "./stamps.ts";
import { Identity } from "./model.ts";
import type { Image } from "./fingerprint.ts";

const manifests = new WeakMap<Metadata, readonly string[]>();
function roots(data: Metadata) {
  const result = new Set<string>();
  for (const [path] of data.hashes)
    if (/(?:^|\/)(?:package\.json|pnpm-workspace\.yaml|bun\.lock|pnpm-lock\.yaml)$/u.test(path))
      result.add(dirname(path));
  return Object.freeze([...result]);
}

function inspect(root: string, dir: string) {
  const path = join(dir, "node_modules");
  const target = join(root, path);
  const status = installationStamp(target);
  const stamps = new Map([[target, status]]);
  for (const name of ["bun.lock", "pnpm-lock.yaml", "package.json", "pnpm-workspace.yaml"]) {
    const file = join(root, dir, name);
    stamps.set(file, stamp(file));
  }
  return { stamps, link: status === "absent" ? null : Object.freeze({ path, target }) };
}

export function inventory() {
  const observations = new Map<string, ReturnType<typeof inspect>>();
  return (cwd: string, data: Metadata, root: string, stamps: Map<string, string>) => {
    const dirs = manifests.getOrInsertComputed(data, () => roots(data));
    const links = [];
    for (const dir of new Set([...ancestors(cwd), ...dirs])) {
      const result = observations.getOrInsertComputed(join(root, dir), () => inspect(root, dir));
      for (const [path, status] of result.stamps) stamps.set(path, status);
      if (result.link) links.push(result.link);
    }
    return links;
  };
}

export const Binaries = Context.Reference<Binary[] | undefined>("tenet/sandbox/binaries", {
  defaultValue: () => undefined,
});
export const Fresh = Context.Reference<boolean>("tenet/sandbox/fresh", {
  defaultValue: () => false,
});

const Hints = Schema.fromJsonString(
  Schema.Struct({
    key: Identity,
    shards: Schema.Array(Schema.Tuple([Identity, Identity])),
    seal: Identity,
  }),
);
const encode = Schema.encodeSync(Hints);
const decode = Schema.decodeUnknownOption(Hints, { onExcessProperty: "error" });
const producer = fingerprint(["installation/1", Bun.version, process.platform, process.arch]);
const extractor = fingerprint(["tenet.installation/3", "tenet.files/2", "stamp/2"]);

function previous(raw: Uint8Array | null, key: string) {
  const prior = new Map<string, string>();
  if (!raw) return prior;
  const known = decode(new TextDecoder().decode(raw));
  if (
    Option.isSome(known) &&
    known.value.key === key &&
    known.value.seal === hash([key, known.value.shards])
  )
    for (const [stamp, digest] of known.value.shards) prior.set(stamp, digest);
  return prior;
}
export const hints = Effect.fnUntraced(function* (binding: string | undefined) {
  const binaries = yield* Binaries;
  if (!binding || !binaries?.length || (yield* Fresh)) return;
  const store = yield* Effect.serviceOption(DerivedSummaryStore);
  if (Option.isNone(store)) return;
  const ordered = binaries.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const key = hash([binding, ordered]);
  const identity: DerivedSummaryIdentity = {
    schema: "tenet.installation/1",
    key: fingerprint(key),
    extractor,
    producer,
  };
  const raw = yield* store.value.read(identity).pipe(Effect.orElseSucceed(() => null));
  const prior = previous(raw, key);
  const current = new Map<string, string>();
  const save = Effect.fnUntraced(function* () {
    const write = store.value.write;
    if (
      !write ||
      !current.size ||
      (prior.size === current.size && [...current].every(([k, v]) => prior.get(k) === v))
    )
      return;
    const shards = [...current];
    const bytes = new TextEncoder().encode(encode({ key, shards, seal: hash([key, shards]) }));
    yield* write.call(store.value, identity, bytes).pipe(Effect.ignore);
  });
  return { prior, current, save };
});

// Each file must have a high-resolution change identity. Coarse or missing stamps require hashing.
export function contentKey(image: Image, files: Image["files"]) {
  const parts = [];
  for (const file of files) {
    const stamp = image.stamps.get(file.source);
    const change = stamp?.split("/")[4];
    if (!change || change.endsWith("000000")) return;
    parts.push([file.path, stamp]);
  }
  return hash(parts);
}
