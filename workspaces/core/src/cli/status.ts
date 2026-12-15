import { Effect } from "effect";
import { workingTree } from "./working-tree.ts";
import { status as guide } from "../guide/index.ts";
import { openHistory, type History } from "../storage/index.ts";
import type { Action } from "./definitions.ts";
import { CliIO, CliIoError } from "./io.ts";
import { report } from "./report.ts";
import { present } from "./render/text.ts";
import { cached, summary } from "./repository.ts";

type Status = Extract<Action, { cmd: "status" }>;

const repository = Effect.fnUntraced(function* (root: string, history: History, strict: boolean) {
  const last = yield* history.latestSummary();
  const overlay = yield* history.latestOverlaySummary();
  if (last && !strict) {
    const current = yield* cached(root, last.repository);
    if (current)
      return {
        snapshot: last.snapshot,
        repository: summary(current, last, last.snapshot, overlay),
      };
  }
  const project = yield* workingTree(root);
  const { repository, snapshot } = yield* guide(project, null, null);
  if (!repository?.health) return yield* new CliIoError({ message: "Missing repository health" });
  const current = { ...repository, health: repository.health };
  return { snapshot, repository: summary(current, last, snapshot, overlay) };
});

function invalid({ legacy, health, contracts }: ReturnType<typeof summary>) {
  return !!(
    !contracts ||
    legacy?.count ||
    legacy?.issues.length ||
    health.legacy_config ||
    health.empty_scopes.length
  );
}

export const status = Effect.fnUntraced(function* (action: Status) {
  const io = yield* CliIO;
  const root = yield* io.cwd;
  const history = yield* openHistory(root);
  if ("run" in action) {
    const sealed = yield* history.read(action.run);
    if (!sealed) return yield* new CliIoError({ message: `No saved run found for ${action.run}.` });
    const exit = yield* report(sealed, action.format, action.includeExcluded);
    return action.noReplayExit ? (0 as const) : exit;
  }
  if (action.path !== null) {
    const project = yield* workingTree(root);
    const result = yield* guide(project, action.path, yield* history.read(null));
    yield* io.out(present(result, action.format));
    return 0 as const;
  }
  const result = yield* repository(root, history, action.strict);
  const view = { schema: "tenet.status/2", mode: "repository", ...result } as const;
  yield* io.out(present(view, action.format));
  if (action.strict && invalid(result.repository)) return 1 as const;
  return 0 as const;
});
