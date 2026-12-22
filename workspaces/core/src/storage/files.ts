import * as fs from "node:fs";
import { join, dirname } from "node:path";
import { strict as assert } from "node:assert";
import { gitExecutable, hashBytes, type Digest } from "../snapshot/index.ts";
export function stat(path: string) {
  return fs.lstatSync(path, { throwIfNoEntry: false });
}
export function directory(path: string, create = false) {
  if (create && !stat(path)) fs.mkdirSync(path, { mode: 0o700, recursive: true });
  const info = stat(path);
  assert(info && info.isDirectory() && info.uid === process.getuid?.(), "Untrusted directory");
  const mode = info.mode & 0o777;
  assert(
    mode === 0o700 || (!create && (mode === 0o500 || mode === 0o555)),
    "Private directory permissions required",
  );
  return path;
}
export function regular(path: string, secure = false) {
  directory(dirname(path));
  const info = stat(path);
  assert(
    info && info.isFile() && info.nlink === 1 && info.uid === process.getuid?.(),
    "Missing or unsafe file",
  );
  if (secure) fs.chmodSync(path, 0o600);
  else assert.equal(info.mode & 0o577, 0o400, "Unsafe storage permissions");
  return info;
}
export function read(path: string, digest?: Digest) {
  regular(path);
  const data = fs.readFileSync(path, { flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW });
  if (digest) assert.equal(hashBytes(data), digest, "Corrupted record");
  return data;
}
export function fastTestIO() {
  return process.env.NODE_ENV === "test" && process.env.TENET_TEST_NO_FSYNC === "1";
}
export function sync(path: string) {
  if (fastTestIO()) return;
  const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  using file = {
    [Symbol.dispose]() {
      fs.closeSync(fd);
    },
  };
  void file;
  fs.fsyncSync(fd);
}
export function create(path: string, data: Uint8Array, flush = true) {
  directory(dirname(path));
  fs.writeFileSync(path, data, { flag: "wx", mode: 0o600 });
  if (flush) sync(path);
}
export function rename(from: string, to: string) {
  directory(from);
  directory(dirname(to));
  assert(!stat(to), "Destination already exists");
  fs.renameSync(from, to);
}
export function move(from: string, to: string) {
  rename(from, to);
  sync(dirname(from));
  if (dirname(to) !== dirname(from)) sync(dirname(to));
}
function inRepository(root: string) {
  for (let dir = root; ; dir = dirname(dir)) {
    if (stat(join(dir, ".git"))) return true;
    if (dir === dirname(dir)) return false;
  }
}
function untracked(root: string) {
  if (!inRepository(root)) return;
  const git = Bun.spawnSync([gitExecutable(root), "ls-files", "-z", "--", ".tenet/v2"], {
    cwd: root,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, GIT_OPTIONAL_LOCKS: "0" },
  });
  if (git.exitCode !== 0)
    assert(
      !stat(join(root, ".git")) && git.stderr.toString().includes("not a git repository"),
      "Cannot establish private storage",
    );
  else assert(!git.stdout.length, "Tracked run store");
}
function storage({ root, create }: { root: string; create: boolean }) {
  const repo = fs.realpathSync(root);
  untracked(repo);
  const parent = join(repo, ".tenet");
  if (create && !stat(parent)) fs.mkdirSync(parent, { mode: 0o700, recursive: true });
  const metadata = stat(parent);
  assert(
    metadata?.isDirectory() && metadata.uid === process.getuid?.() && !(metadata.mode & 0o022),
    "Unsafe .tenet",
  );
  const base = directory(join(parent, "v2"), create);
  for (const name of ["sessions", "runs"]) directory(join(base, name), create);
  const index = join(base, "index.sqlite");
  for (const suffix of ["", "-shm", "-wal", "-journal"])
    if (stat(index + suffix)) regular(index + suffix);
  return { base, index };
}
export function existing(root: string) {
  if (!stat(join(root, ".tenet/v2/index.sqlite"))) return null;
  return storage({ root, create: false });
}
export function prepare(root: string) {
  const { base, index } = storage({ root, create: true });
  if (!stat(index)) {
    const fd = fs.openSync(
      index,
      fs.constants.O_CREAT | fs.constants.O_NOFOLLOW | fs.constants.O_WRONLY,
      0o600,
    );
    fs.closeSync(fd);
    regular(index);
    sync(base);
  }
  return base;
}

export function handle(path: string, flags: number) {
  const fd = fs.openSync(path, flags | fs.constants.O_NOFOLLOW, 0o600);
  return {
    fd,
    [Symbol.dispose]() {
      fs.closeSync(fd);
    },
  };
}

export function readRange(fd: number, offset: number, length: number) {
  const bytes = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const count = fs.readSync(fd, bytes, done, length - done, offset + done);
    assert(count > 0, "Truncated record");
    done += count;
  }
  return bytes;
}

export function stamp({ path, renaming = false }: { path: string; renaming?: boolean }) {
  const info = fs.lstatSync(path, { bigint: true });
  return [
    info.dev,
    info.ino,
    info.size,
    info.mode,
    info.nlink,
    info.mtimeNs,
    renaming ? "" : info.ctimeNs,
  ].join("/");
}
