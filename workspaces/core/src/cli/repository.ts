import { Effect } from "effect";
import { join, dirname } from "node:path";
import { lstatSync } from "node:fs";
import { ioError } from "./io.ts";
import { openHistory, publishedHistory } from "../storage/index.ts";
import { scanArchive } from "../review/index.ts";
export function repository(cwd: string) {
  return Effect.try({
    try: () => {
      const start = cwd;
      for (let dir = start; ; dir = dirname(dir)) {
        if (
          lstatSync(join(dir, ".git"), { throwIfNoEntry: false }) ||
          lstatSync(join(dir, ".tenet/v2/index.sqlite"), { throwIfNoEntry: false })
        )
          return dir;
        if (dir === dirname(dir)) return start;
      }
    },
    catch: ioError,
  });
}
export const published = Effect.fn("tenet.cli.published")(function* (root: string) {
  return yield* Effect.result(publishedHistory(root));
});

export const history = Effect.fn("tenet.cli.history")(function* (root: string) {
  const present = yield* Effect.try({
    try: () => lstatSync(join(root, ".tenet/v2/index.sqlite"), { throwIfNoEntry: false }),
    catch: ioError,
  });
  if (!present) return null;
  return yield* openHistory(root, scanArchive);
});
