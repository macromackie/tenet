import { Effect } from "effect";
import { workingTree } from "./working-tree.ts";
import { status as guide } from "../guide/index.ts";
import { openHistory } from "../storage/index.ts";
import type { Action } from "./definitions.ts";
import { CliIO, CliIoError } from "./io.ts";
import { report } from "./report.ts";
import { present } from "./render/text.ts";

export const status = Effect.fnUntraced(function* (action: Extract<Action, { cmd: "status" }>) {
  const io = yield* CliIO;
  const root = yield* io.cwd;
  const history = yield* openHistory(root);
  if ("run" in action) {
    const sealed = yield* history.read(action.run);
    if (!sealed) return yield* new CliIoError({ message: `No saved run found for ${action.run}.` });
    return yield* report(sealed, action.format);
  }
  const project = yield* workingTree(root);
  const result = yield* guide(project, action.path, yield* history.read(null));
  yield* io.out(present(result, action.format));
  return 0 as const;
});
