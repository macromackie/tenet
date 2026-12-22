import { Context, Effect, Schema } from "effect";
import { gitError, run } from "./git-process.ts";
import { SnapshotNotFoundError } from "./errors.ts";
import { file, type File } from "./inputs.ts";
import type { Entry } from "./model.ts";
import { decode, excluded, uniquePath } from "./paths.ts";

type BlobRef = { path: string; oid: string; mode: Entry["mode"] };

export const GitOid = Schema.String.check(Schema.isPattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u));
const validOid = Schema.is(GitOid);
const modes = new Map<string, Entry["mode"]>([
  ["100644", "file"],
  ["100755", "executable"],
  ["120000", "symlink"],
]);

function inventory(output: string) {
  return Effect.gen(function* () {
    const seen = new Set<string>();
    const refs: BlobRef[] = [];
    for (const row of output.split("\0")) {
      if (!row) continue;
      const match = /^(\d+) blob ([0-9a-f]+)\t(.+)$/su.exec(row);
      if (!match) return yield* gitError(`Unsupported Git entry: ${row}`);
      const mode = modes.get(match[1] ?? "");
      if (!mode || !validOid(match[2]) || !match[3])
        return yield* gitError(`Unsupported Git entry: ${row}`);
      if (excluded(match[3])) continue;
      refs.push({ path: yield* uniquePath(match[3], seen), oid: match[2], mode });
    }
    return refs;
  });
}

export function blobDigest(bytes: Uint8Array, oid: string) {
  const hash = new Bun.CryptoHasher(oid.length === 40 ? "sha1" : "sha256");
  hash.update("blob " + bytes.length + "\0");
  hash.update(bytes);
  return hash.digest("hex");
}

function blobFile(bytes: Uint8Array, mode: Entry["mode"], checkpoint: boolean) {
  // A shared checkpoint blob must not pin the whole batch from an older tree.
  return file(checkpoint ? new Uint8Array(bytes) : bytes, mode);
}

function unpack(
  refs: BlobRef[],
  data: Uint8Array,
  verified: Map<string, File>,
  checkpoint: boolean,
) {
  return Effect.gen(function* () {
    const tree = new Map<string, File>();
    let offset = 0;
    for (const { oid, path, mode } of refs) {
      const known = verified.get(oid);
      if (known) {
        const entry = Object.freeze({ hash: known.entry.hash, mode });
        tree.set(path, { entry, data: known.data });
        continue;
      }
      const newline = data.indexOf(10, offset);
      if (newline < 0) return yield* gitError(`Missing Git object for ${path}`);
      const header = yield* decode(data.subarray(offset, newline));
      const length = Number(/^\w+ blob (\d+)$/u.exec(header)?.[1]);
      const end = newline + 1 + length;
      if (header !== `${oid} blob ${length}` || !Number.isSafeInteger(length) || data[end] !== 10) {
        return yield* gitError(`Invalid Git object for ${path}`);
      }
      const bytes = data.subarray(newline + 1, end);
      if (blobDigest(bytes, oid) !== oid) return yield* gitError("Corrupt Git object for " + path);
      const blob = blobFile(bytes, mode, checkpoint);
      verified.set(oid, blob);
      tree.set(path, blob);
      offset = end + 1;
    }
    if (offset !== data.length) return yield* gitError("Unexpected Git batch output");
    return tree;
  });
}

function resolve(repo: string, ref: string) {
  return Effect.gen(function* () {
    const args = ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`];
    const text = yield* decode(yield* run({ repo, args, options: { allowMissing: true } }));
    const oid = text.trim();
    if (oid && !validOid(oid)) return yield* gitError("Invalid Git revision");
    return oid;
  });
}

const commits = Effect.fnUntraced(function* (repo: string, ref: string) {
  if (ref === "HEAD") {
    const head = yield* resolve(repo, "HEAD");
    return [head, head] as const;
  }
  // Restrict the multi-revision form to single names. Ranges and exclusions
  // must still pass Git's single-commit verification.
  if (/^[\w./-]+$/u.test(ref) && !ref.includes("..") && !ref.startsWith("-")) {
    const args = [
      "rev-parse",
      "--revs-only",
      "--end-of-options",
      "HEAD^{commit}",
      ref + "^{commit}",
    ];
    const rows = (yield* decode(yield* run({ repo, args }))).trim().split("\n");
    const [head, commit] = rows;
    if (rows.length === 2 && validOid(head) && validOid(commit)) return [head, commit] as const;
  }
  return yield* Effect.all([resolve(repo, "HEAD"), resolve(repo, ref)], { concurrency: 2 });
});

export const resolveGitBase = Effect.fnUntraced(function* ({
  root,
  ref,
}: {
  root: string;
  ref: string | null;
}) {
  if (ref === null) {
    const head = yield* resolve(root, "HEAD");
    return { head, base: head, refSha: head };
  }
  const [head, commit] = yield* commits(root, ref);
  if (!ref || !commit || !head)
    return yield* new SnapshotNotFoundError({ message: `Cannot resolve Git base: ${ref}` });
  if (head === commit) return { head, base: head, refSha: head };
  const text = yield* decode(
    yield* run({ repo: root, args: ["merge-base", commit, head], options: { allowMissing: true } }),
  );
  const base = text.trim();
  if (base && !validOid(base)) return yield* gitError("Invalid Git merge base");
  return { head, base, refSha: commit };
});

function indexItem(row: string) {
  if (row.startsWith("? ") && row.length > 2) return { path: row.slice(2), stage: null };
  const match = /^. (\d+) ([0-9a-f]+) [0-3]\t/u.exec(row);
  if (!match || !validOid(match[2]) || match[0].length === row.length) return;
  return { path: row.slice(match[0].length), stage: modes.get(match[1] ?? "") + ":" + match[2] };
}

export const gitPaths = Effect.fnUntraced(function* (repo: string) {
  const data = yield* run({
    repo,
    args: ["ls-files", "-z", "-t", "--stage", "--others", "--exclude-standard"],
  });
  const index = new Map<string, string>();
  const tracked = new Set<string>();
  const paths = new Set<string>();
  for (const row of (yield* decode(data)).split("\0")) {
    if (!row) continue;
    const item = indexItem(row);
    if (!item) return yield* gitError("Invalid Git index record");
    const { path, stage } = item;
    if (excluded(path)) continue;
    if (paths.has(path)) return yield* gitError("Ambiguous Git index path: " + path);
    paths.add(path);
    if (stage) {
      tracked.add(path);
      index.set(path, stage);
    }
  }
  return { paths: [...paths], tracked, index };
});

export const knownDeletions = Context.Reference<Set<string> | undefined>(
  "tenet/snapshot/deletions",
  {
    defaultValue: () => undefined,
  },
);

export const stagedDeletions = Effect.fnUntraced(function* (repo: string) {
  const known = yield* knownDeletions;
  if (known) return known;
  const data = yield* run({
    repo,
    args: ["diff", "--cached", "--name-only", "--diff-filter=D", "--no-renames", "-z"],
  });
  return new Set((yield* decode(data)).split("\0"));
});

export const seedTree = Effect.fnUntraced(function* (
  repo: string,
  oid: string,
  base: string,
  blobs?: ReadonlyMap<string, File>,
) {
  if (!validOid(oid) || !validOid(base)) return yield* gitError("Expected full Git commit IDs");
  const [result, listing] = yield* Effect.all(
    [
      Effect.result(
        run({ repo, args: ["merge-base", oid, base], options: { allowMissing: true } }),
      ),
      Effect.result(listTree(repo, oid)),
    ],
    { concurrency: 2 },
  );
  if (result._tag === "Failure" || (yield* decode(result.success)).trim() !== oid) {
    const commit = yield* resolve(repo, oid);
    if (!commit) return null;
    if (commit !== oid) return yield* gitError("Expected a commit, not a tag");
    if (result._tag === "Failure") return yield* result.failure;
    const shallow = yield* decode(
      yield* run({ repo, args: ["rev-parse", "--is-shallow-repository"] }),
    );
    if (shallow.trim() === "true") return null;
    return yield* gitError("Ceiling seed is not an ancestor of the comparison base");
  }
  return (yield* readTree(repo, yield* Effect.fromResult(listing), blobs)).tree;
});

const listTree = Effect.fnUntraced(function* (repo: string, commit: string) {
  return yield* inventory(yield* decode(yield* run({ repo, args: ["ls-tree", "-rz", commit] })));
});

export const gitInputs = Effect.fnUntraced(function* (
  repo: string,
  base: string,
  versioned: boolean,
) {
  const [git, listing] = yield* Effect.all(
    [gitTree(repo, base), versioned ? gitPaths(repo) : Effect.succeed(undefined)],
    { concurrency: 2 },
  );
  return { ...git, listing };
});

const gitTree = Effect.fnUntraced(function* (repo: string, commit: string) {
  if (!commit) return { tree: new Map<string, File>(), blobs: new Map<string, File>(), refs: [] };
  const refs = yield* listTree(repo, commit);
  return yield* readTree(repo, refs);
});

// Successive history checkpoints often share objects absent from the base.
// Retain just the previous checkpoint alongside this comparison's verified blobs.
type Blobs = ReadonlyMap<string, File>;
const checkpoints = new WeakMap<Blobs, Blobs>();

const readTree = Effect.fnUntraced(function* (repo: string, refs: BlobRef[], prior?: Blobs) {
  const checkpoint = prior && checkpoints.get(prior);
  const blobs = new Map<string, File>();
  const ids = new Set<string>();
  for (const { oid } of refs) {
    const known = prior?.get(oid) ?? checkpoint?.get(oid);
    if (known) blobs.set(oid, known);
    else ids.add(oid);
  }
  const data = ids.size
    ? yield* run({
        repo,
        args: ["cat-file", "--batch", "--buffer"],
        options: { input: new Blob([[...ids].join("\n"), "\n"]) },
      })
    : new Uint8Array();
  const tree = yield* unpack(refs, data, blobs, !!prior);
  if (prior) checkpoints.set(prior, blobs);
  return { tree, blobs, refs };
});

export function unchangedIndex(refs: readonly BlobRef[], index: Map<string, string>) {
  return (
    refs.length === index.size &&
    refs.every(({ path, mode, oid }) => index.get(path) === mode + ":" + oid)
  );
}

export const gitRenames = Effect.fnUntraced(function* (repo: string, commit: string) {
  const args = [
    "diff",
    "--cached",
    "--no-ext-diff",
    "--name-status",
    "-z",
    "-M",
    "--diff-filter=R",
    commit,
    "--",
  ];
  const rows = (yield* decode(yield* run({ repo, args }))).split("\0");
  const moves = new Map<string, string>();
  for (let i = 0; i < rows.length - 1; i += 3) {
    const from = rows[i + 1];
    const path = rows[i + 2];
    if (!from || !path || !/^R\d+$/u.test(rows[i] ?? ""))
      return yield* gitError("Invalid Git rename");
    if (!excluded(path) && !excluded(from)) moves.set(path, from);
  }
  return moves;
});
