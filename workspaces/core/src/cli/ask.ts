import { Effect } from "effect";
import { ask, reviewProviderLayer } from "../review/index.ts";
import { problem } from "../check/index.ts";
import { history } from "./repository.ts";
import type { ConfiguredCommand, Services } from "./definitions.ts";
export const explain = Effect.fn("tenet.cli.ask")(function* (
  root: string,
  action: Extract<ConfiguredCommand, { cmd: "ask" }>,
  services: Services,
) {
  const store = yield* history(root);
  if (!store) return yield* problem("No recorded checks in this repository.", "history");
  return yield* ask(store, action.target, action.question, action.options).pipe(
    Effect.provide(reviewProviderLayer(services.provider)),
  );
});
