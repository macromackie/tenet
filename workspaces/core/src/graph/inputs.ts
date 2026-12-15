import { Effect } from "effect";
import type { Reader } from "../kernel/index.ts";
import type { Snapshot, Entry } from "../snapshot/index.ts";
import { GraphDecodeError } from "./errors.ts";

export function within(root: string, file: string) {
  return root === "." || file === root || file.startsWith(root + "/");
}

export const contents = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  path: string,
  gaps: string[],
) {
  return yield* decodeContents(view, yield* read.get(view.file, path), path, gaps);
});

export const decodeContents = Effect.fnUntraced(function* (
  view: Snapshot,
  entry: Entry | null,
  path: string,
  gaps: string[],
) {
  if (!entry) {
    gaps.push(path + ": file missing");
    return null;
  }
  if (entry.mode === "symlink") {
    gaps.push(path + ": unsupported symlink");
    return null;
  }
  const bytes = yield* view.bytes(entry.hash);
  if (bytes.includes(0)) {
    gaps.push(path + ": binary content");
    return null;
  }
  return yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    catch: (cause) => new GraphDecodeError({ message: path + ": invalid UTF-8", cause }),
  }).pipe(
    Effect.catch((error) => {
      gaps.push(error.message);
      return Effect.succeed(null);
    }),
  );
});
