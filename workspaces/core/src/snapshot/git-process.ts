import { Effect } from "effect";
import { SnapshotGitError } from "./errors.ts";

export function gitError(message: string, cause?: unknown) {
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

export const run = Effect.fn("tenet.snapshot.git")(function* (
  repo: string,
  args: string[],
  { input, allowMissing, maxBytes }: Options = {},
) {
  yield* Effect.annotateCurrentSpan({ repo, mode: args[0] });
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const child = yield* Effect.acquireRelease(spawn(repo, args, input), release);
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
