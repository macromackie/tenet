import * as fs from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { dependencyNames, destination, inside, signature, type Stamp } from "./dependency.ts";

export const format = "tenet.installation/4";
export type Input = {
  root: string;
  target: string;
  modules: boolean;
  prior: ReadonlyMap<string, string> | undefined;
};

type Link = { target: string; resolved: string | null };
type File = { path: string; source: string; info: Stamp };
type Shard = { key: string | undefined; digest: string };
type Tree = {
  paths: string[];
  stamps: bigint[];
  members: (string | null)[];
  links: Link[];
  files: File[];
  shards: Shard[];
  hash: Bun.CryptoHasher;
};

function tree(): Tree {
  return {
    paths: [],
    stamps: [],
    members: [],
    links: [],
    files: [],
    shards: [],
    hash: new Bun.CryptoHasher("sha256").update("tenet.tree/1"),
  };
}

function frame(hash: Bun.CryptoHasher, fields: readonly (string | number | null)[]) {
  const header = JSON.stringify(fields);
  hash.update(String(Buffer.byteLength(header)) + ":").update(header);
}

function record(part: Tree, path: string, info: Stamp) {
  const { dev, ino, mode, size, ctimeNs, mtimeNs, birthtimeNs } = info;
  part.paths.push(path);
  part.stamps.push(dev, ino, mode, size, ctimeNs, mtimeNs, birthtimeNs);
}

function finish(part: Tree) {
  const { paths, stamps, members, links, shards, hash } = part;
  for (const { digest } of shards) frame(hash, ["shard", digest]);
  // Some filesystems use the high bit of an unsigned inode number.
  const packed = BigInt64Array.from(stamps);
  const exact = stamps.every((n, i) => n === packed[i]) ? packed : stamps;
  return { paths, stamps: exact, members, links, shards, digest: hash.digest("hex") };
}
export type Part = ReturnType<typeof finish>;

function directory(part: Tree, path: string, source: string, info: Stamp, modules: boolean) {
  frame(part.hash, ["dir", path, Number(info.mode & 0o777n)]);
  const names = modules ? dependencyNames(source) : fs.readdirSync(source).sort();
  part.members.push(modules ? JSON.stringify(names) : null);
  return names;
}

// Keep parent observations in walk order. Only actual directories can be split.
export function partition(input: Input) {
  const parts: (Part | string)[] = [];
  function expand(path: string) {
    const source = join(input.target, path);
    const info = fs.lstatSync(source, { bigint: true });
    if (!info.isDirectory()) {
      parts.push(path);
      return;
    }
    const part = tree();
    record(part, path, info);
    const names = directory(part, path, source, info, input.modules);
    parts.push(finish(part));
    for (const name of names) {
      if (path === "." && input.modules && (name === ".bun" || name.startsWith("@"))) expand(name);
      else parts.push(join(path, name));
    }
  }
  expand(".");
  return parts;
}

function redirect(part: Tree, root: string, { path, source, info }: File) {
  const bytes = fs.readlinkSync(source, { encoding: "buffer" });
  const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const target = resolve(dirname(source), raw);
  if (!inside(root, target)) return "Dependency link outside project: " + source;
  const resolved = destination(source);
  if (resolved !== null && !inside(root, resolved))
    return "Dependency link outside project: " + source;
  part.links.push({ target, resolved });
  frame(part.hash, [
    "link",
    path,
    raw,
    relative(root, target),
    String(info.mode),
    String(info.size),
    resolved === null ? null : relative(root, resolved),
  ]);
  return;
}

// Coarse change times cannot establish that file bytes are unchanged.
function contentKey(files: File[]) {
  const parts = [];
  for (const { path, info } of files) {
    if (typeof info.ctimeNs !== "bigint" || info.ctimeNs % 1_000_000n === 0n) return;
    parts.push([path, signature(info)]);
  }
  return Bun.SHA256.hash(JSON.stringify(parts), "hex");
}

const flag = fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;

async function read(files: File[]) {
  const buffers = await Promise.allSettled(
    files.map(({ source }) => fs.promises.readFile(source, { flag })),
  );
  const hash = new Bun.CryptoHasher("sha256").update("tenet.files/2");
  for (const [index, result] of buffers.entries()) {
    if (result.status === "rejected") return Promise.reject(result.reason);
    const file = files[index];
    if (!file || result.value.length !== Number(file.info.size)) return;
    frame(hash, ["file", file.path, Number(file.info.mode & 0o777n), result.value.length]);
    hash.update(result.value);
  }
  return hash.digest("hex");
}

function* batches(files: File[]) {
  let start = 0,
    bytes = 0;
  for (const [index, file] of files.entries()) {
    bytes += Number(file.info.size);
    if (index - start < 31 && bytes < 4 * 1024 * 1024) continue;
    yield files.slice(start, index + 1);
    start = index + 1;
    bytes = 0;
  }
  if (start < files.length) yield files.slice(start);
}

function walk(part: Tree, input: Input, path: string, source: string): string | undefined {
  const info = fs.lstatSync(source, { bigint: true });
  record(part, path, info);
  if (info.isSymbolicLink()) return redirect(part, input.root, { path, source, info });
  if (info.isFile()) {
    part.files.push({ path, source, info });
    return;
  }
  if (!info.isDirectory()) return "Unsupported dependency: " + source;
  const modules = input.modules || path.split("/").includes("node_modules");
  for (const name of directory(part, path, source, info, modules)) {
    const problem = walk(part, input, join(path, name), join(source, name));
    if (problem) return problem;
  }
  return;
}

export async function scan(input: Input, path: string, cancelled?: () => boolean) {
  const part = tree();
  const problem = walk(part, input, path, join(input.target, path));
  if (problem) return problem;
  for (const files of batches(part.files)) {
    if (cancelled?.()) return "Fingerprint cancelled";
    const key = input.prior && contentKey(files);
    const known = key && input.prior?.get(key);
    const digest = known ?? (await read(files));
    if (!digest) return "Dependency size changed";
    part.shards.push({ key, digest });
  }
  return finish(part);
}
