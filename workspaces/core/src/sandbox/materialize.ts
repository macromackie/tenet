import { mkdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { Effect } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { io, materializeError } from "./errors.ts";
import { manifestIndex } from "./manifest.ts";
import type { Command } from "./model.ts";

export const populate = Effect.fnUntraced(function* (view: Snapshot, cmd: Command, tree: string) {
  const { links } = yield* manifestIndex(view, cmd.files).pipe(Effect.mapError(materializeError));
  const parents = new Set(cmd.files.map(({ path }) => dirname(join(tree, path))));
  const parallel = { concurrency: 16, discard: true } satisfies {
    concurrency: number;
    discard: true;
  };
  yield* Effect.forEach(parents, (dir) => io(() => mkdir(dir, { recursive: true })), parallel);
  yield* Effect.forEach(
    cmd.files,
    Effect.fnUntraced(function* ({ path, entry }: Command["files"][number]) {
      if (entry.mode === "symlink") return;
      const bytes = yield* view.bytes(entry.hash).pipe(Effect.mapError(materializeError));
      const mode = entry.mode === "executable" ? 0o700 : 0o600;
      yield* io(() => writeFile(join(tree, path), bytes, { flag: "wx", mode }));
    }),
    parallel,
  );
  for (const [path, dest] of links) {
    yield* io(() => symlink(posix.relative(dirname(path), dest), join(tree, path)));
  }
});
