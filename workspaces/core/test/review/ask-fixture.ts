import { join } from "node:path";
import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { ask, scanArchive, reviewProviderLayer, type StreamFn } from "../../src/review/index.ts";
import { openHistory } from "../../src/storage/index.ts";
import { options } from "./harness.ts";

export function run(root: string, target: string, stream: StreamFn, question: string | null) {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* openHistory(root, scanArchive);
        return yield* ask(store, target, question, options);
      }),
    ).pipe(Effect.provide(reviewProviderLayer({ stream }))),
  );
}

export function sealed(root: string) {
  const dir = join(root, ".tenet/v2/runs");
  return [...new Bun.Glob("**/*").scanSync({ cwd: dir, onlyFiles: true })]
    .sort()
    .map((path) => [path, Bun.SHA256.hash(readFileSync(join(dir, path)), "hex")]);
}
