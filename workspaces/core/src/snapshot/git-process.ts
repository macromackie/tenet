import { Effect } from "effect";
import { SnapshotGitError } from "./errors.ts";

export function gitError(message: string, cause?: unknown) {
  return new SnapshotGitError({ message, cause });
}

let developerGit: string | undefined;

const executable = Effect.fnUntraced(function* (repo: string) {
  // Only Apple's shim needs resolving. Keep Git-only paths and caller-selected tools intact.
  if (process.platform !== "darwin" || Bun.which("git", { cwd: repo }) !== "/usr/bin/git")
    return "git";
  if (developerGit) return developerGit;
  const selected = yield* invoke({
    repo,
    bin: "/usr/bin/xcrun",
    args: ["-f", "git"],
    options: { maxBytes: 4096 },
  }).pipe(
    Effect.timeout("5 seconds"),
    Effect.catch(() => Effect.succeed(null)),
  );
  const path = selected ? new TextDecoder().decode(selected).trim() : "";
  developerGit = /^\/(Applications|Library)\/.+\/usr\/bin\/git$/u.test(path)
    ? path
    : "/usr/bin/git";
  return developerGit;
});

type Invocation = { repo: string; bin: string; args: string[]; options: Options };
function spawn({ repo, bin, args, options: { input } }: Invocation) {
  return Effect.try({
    try: () =>
      Bun.spawn([bin, ...args], {
        cwd: repo,
        env:
          bin === "/usr/bin/xcrun"
            ? { PATH: "/usr/bin" }
            : {
                PATH: process.env.PATH,
                HOME: process.env.HOME,
                GIT_OPTIONAL_LOCKS: "0",
                GIT_NO_REPLACE_OBJECTS: "1",
                GIT_NO_LAZY_FETCH: "1",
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

type Options = { input?: Blob; allowMissing?: boolean; maxBytes?: number };

const read = Effect.fnUntraced(function* (stream: ReadableStream<Uint8Array>, limit?: number) {
  const bytes = yield* Effect.tryPromise({
    try: async () => {
      if (limit === undefined) return Bun.readableStreamToBytes(stream);
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of stream) {
        size += chunk.length;
        if (size > limit) return null;
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, size);
    },
    catch: (cause) => gitError("Cannot read Git output", cause),
  });
  if (!bytes) return yield* gitError("Git output exceeds byte limit");
  return bytes;
});

const invoke = Effect.fnUntraced(function* (request: Invocation) {
  const {
    args,
    options: { allowMissing, maxBytes },
  } = request;
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const child = yield* Effect.acquireRelease(spawn(request), release);
      const failed = (cause: unknown) => gitError(`git ${args[0]} failed`, cause);
      const [code, bytes, error] = yield* Effect.all(
        [
          Effect.tryPromise({ try: () => child.exited, catch: failed }),
          read(child.stdout, maxBytes),
          read(child.stderr, 64 * 1024),
        ],
        { concurrency: 3 },
      );
      if (code !== 0 && !(allowMissing && code === 1)) {
        const detail = new TextDecoder().decode(error).trim();
        return yield* gitError(`git ${args[0]} failed: ${detail}`);
      }
      return bytes;
    }),
  );
});

export const run = Effect.fn("tenet.snapshot.git")(function* ({
  repo,
  args,
  options = {},
}: {
  repo: string;
  args: string[];
  options?: Options;
}) {
  yield* Effect.annotateCurrentSpan({ repo, mode: args[0] });
  const bin = yield* executable(repo);
  return yield* invoke({ repo, bin, args, options });
});
