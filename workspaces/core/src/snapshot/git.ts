import { Effect, Schema } from "effect";
import { SnapshotGitError, SnapshotNotFoundError } from "./errors.ts";
import { file, type File } from "./inputs.ts";
import type { Entry } from "./model.ts";
import { decode, excluded, uniquePath } from "./paths.ts";

type BlobRef = { path: string; oid: string; mode: Entry["mode"] };

function gitError(message: string, cause?: unknown) {
  return new SnapshotGitError({ message, cause });
}

function spawn(repo: string, args: string[], input?: Blob) {
  return Effect.try({
    try: () =>
      Bun.spawn(["git", ...args], {
        cwd: repo,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          GIT_OPTIONAL_LOCKS: "0",
          GIT_NO_REPLACE_OBJECTS: "1",
        },
        stdin: input ?? "ignore",
        stdout: "pipe",
        stderr: "pipe",
      }),
    catch: (cause) => gitError(`Cannot launch git ${args[0]}`, cause),
  });
}

function release(child: Bun.Subprocess) {
  return Effect.gen(function* () {
    if (child.exitCode !== null || child.signalCode !== null) return;
    yield* Effect.try({
      try: () => child.kill("SIGKILL"),
      catch: (cause) => gitError("Cannot stop Git", cause),
    }).pipe(Effect.catch((error) => Effect.logError(error)));
    yield* Effect.tryPromise({
      try: () => child.exited,
      catch: (cause) => gitError("Cannot reap Git", cause),
    }).pipe(Effect.catch((error) => Effect.logError(error)));
  });
}

const run = Effect.fn("tenet.snapshot.git")(function* (
  repo: string,
  args: string[],
  input?: Blob,
  allowMissing = false,
) {
  yield* Effect.annotateCurrentSpan({ repo, mode: args[0] });
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const child = yield* Effect.acquireRelease(spawn(repo, args, input), release);
      const failed = (cause: unknown) => gitError(`git ${args[0]} failed`, cause);
      const [code, bytes, error] = yield* Effect.all(
        [
          Effect.tryPromise({ try: () => child.exited, catch: failed }),
          Effect.tryPromise({
            try: async () => Bun.readableStreamToBytes(child.stdout),
            catch: failed,
          }),
          Effect.tryPromise({ try: () => Bun.readableStreamToText(child.stderr), catch: failed }),
        ],
        { concurrency: 3 },
      );
      if (code !== 0 && !(allowMissing && code === 1)) {
        return yield* gitError(`git ${args[0]} failed: ${error.trim()}`);
      }
      return bytes;
    }),
  );
});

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

function unpack(refs: BlobRef[], data: Uint8Array) {
  return Effect.gen(function* () {
    const tree = new Map<string, File>();
    let offset = 0;
    for (const { oid, path, mode } of refs) {
      const newline = data.indexOf(10, offset);
      if (newline < 0) return yield* gitError(`Missing Git object for ${path}`);
      const header = yield* decode(data.subarray(offset, newline));
      const length = Number(/^\w+ blob (\d+)$/u.exec(header)?.[1]);
      const end = newline + 1 + length;
      if (header !== `${oid} blob ${length}` || !Number.isSafeInteger(length) || data[end] !== 10) {
        return yield* gitError(`Invalid Git object for ${path}`);
      }
      tree.set(path, file(data.subarray(newline + 1, end), mode));
      offset = end + 1;
    }
    if (offset !== data.length) return yield* gitError("Unexpected Git batch output");
    return tree;
  });
}

function resolve(repo: string, ref: string) {
  return Effect.gen(function* () {
    const args = ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`];
    const text = yield* decode(yield* run(repo, args, undefined, true));
    const oid = text.trim();
    if (oid && !validOid(oid)) return yield* gitError("Invalid Git revision");
    return oid;
  });
}

export class Git {
  constructor(readonly root: string) {}

  base(ref: string | null) {
    return Effect.gen({ self: this }, function* () {
      const head = yield* resolve(this.root, "HEAD");
      if (ref === null) return head;
      const commit = yield* resolve(this.root, ref);
      if (!ref || !commit || !head)
        return yield* new SnapshotNotFoundError({ message: `Cannot resolve Git base: ${ref}` });
      const text = yield* decode(yield* run(this.root, ["merge-base", commit, head]));
      const base = text.trim();
      if (!validOid(base)) return yield* gitError("Invalid Git merge base");
      return base;
    });
  }

  paths() {
    return Effect.gen({ self: this }, function* () {
      const data = yield* run(this.root, [
        "ls-files",
        "-z",
        "-t",
        "--cached",
        "--others",
        "--exclude-standard",
      ]);
      const tracked = new Set<string>();
      const paths = new Set<string>();
      for (const row of (yield* decode(data)).split("\0")) {
        if (!row) continue;
        if (row[1] !== " " || row.length < 3) return yield* gitError("Invalid Git path");
        const path = row.slice(2);
        if (excluded(path)) continue;
        paths.add(path);
        if (row[0] !== "?") tracked.add(path);
      }
      return { paths: [...paths], tracked };
    });
  }

  stagedDeletions() {
    return Effect.gen({ self: this }, function* () {
      const data = yield* run(this.root, [
        "diff",
        "--cached",
        "--name-only",
        "--diff-filter=D",
        "--no-renames",
        "-z",
      ]);
      return new Set((yield* decode(data)).split("\0"));
    });
  }

  inventory() {
    return Effect.gen({ self: this }, function* () {
      const [head, tracked, output] = yield* Effect.all(
        [
          this.base(null),
          run(this.root, ["ls-files", "-z", "--cached"]),
          run(this.root, [
            "status",
            "--porcelain=v1",
            "--no-renames",
            "-z",
            "--untracked-files=all",
          ]),
        ],
        { concurrency: 3 },
      );
      const files = new Set((yield* decode(tracked)).split("\0").filter((p) => p && !excluded(p)));
      const paths = new Set(files);
      const changed = new Set<string>();
      for (const row of (yield* decode(output)).split("\0")) {
        if (!row) continue;
        const path = row.slice(3);
        if (!path || row[2] !== " ") return yield* gitError("Invalid Git status entry");
        if (excluded(path)) continue;
        changed.add(path);
        if (row[1] === "D") paths.delete(path);
        if (row.startsWith("??")) paths.add(path);
      }
      return {
        head: head || null,
        tracked: [...files].sort(),
        paths: [...paths].sort(),
        changed: [...changed].sort(),
      };
    });
  }

  seed(oid: string, base: string) {
    return Effect.gen({ self: this }, function* () {
      if (!validOid(oid) || !validOid(base)) return yield* gitError("Expected full Git commit IDs");
      const commit = yield* resolve(this.root, oid);
      if (!commit) return null;
      if (commit !== oid) return yield* gitError("Expected a commit, not a tag");
      const common = yield* decode(
        yield* run(this.root, ["merge-base", oid, base], undefined, true),
      );
      if (common.trim() !== oid) {
        const shallow = yield* decode(
          yield* run(this.root, ["rev-parse", "--is-shallow-repository"]),
        );
        if (shallow.trim() === "true") return null;
        return yield* gitError("Ceiling seed is not an ancestor of the comparison base");
      }
      return yield* this.tree(commit);
    });
  }

  tree(commit: string) {
    return Effect.gen({ self: this }, function* () {
      const output = yield* decode(yield* run(this.root, ["ls-tree", "-rz", commit]));
      const refs = yield* inventory(output);
      if (!refs.length) return new Map<string, File>();
      const input = new Blob([refs.map(({ oid }) => oid).join("\n"), "\n"]);
      return yield* unpack(refs, yield* run(this.root, ["cat-file", "--batch"], input));
    });
  }

  renames(commit: string) {
    return Effect.gen({ self: this }, function* () {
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
      const rows = (yield* decode(yield* run(this.root, args))).split("\0");
      const moves = new Map<string, string>();
      for (let i = 0; i < rows.length - 1; i += 3) {
        const from = rows[i + 1];
        const path = rows[i + 2];
        if (!from || !path || !/^R\d+$/u.test(rows[i] ?? ""))
          return yield* gitError("Invalid Git rename");
        moves.set(path, from);
      }
      return moves;
    });
  }
}
