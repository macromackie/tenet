import { Effect } from "effect";
import { ask, reviewProviderLayer } from "../review/index.ts";
import { problem } from "../check/index.ts";
import { history } from "./repository.ts";
import type { Command, Services } from "./definitions.ts";
import { reviewOptions } from "./review.ts";
export const explain = Effect.fn("tenet.cli.ask")(function* (
  root: string,
  action: Extract<Command, { cmd: "ask" }>,
  services: Services,
) {
  const store = yield* history(root);
  if (!store) return yield* problem("No recorded checks in this repository.", "history");
  const options = services.options ?? (yield* reviewOptions());
  return yield* ask(store, action.target, action.question, options).pipe(
    Effect.provide(reviewProviderLayer(services.provider)),
  );
});
