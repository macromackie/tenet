import { Effect } from "effect";
import type { WebBuildError } from "../src/errors.ts";
import { type Candidate, isolated } from "../src/walkthrough/index.ts";

export function verify(run: () => Effect.fn.Return<void, WebBuildError, Candidate>) {
  return Effect.runPromise(isolated(Effect.gen(run)));
}
