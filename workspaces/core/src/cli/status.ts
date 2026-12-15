import { Effect } from "effect";
import { workingTree } from "./working-tree.ts";
import { governed } from "../contracts/index.ts";
import { prioritizeEdits, status as guide } from "../guide/index.ts";
import { openHistory, type History } from "../storage/index.ts";
import type { Action } from "./definitions.ts";
import { CliIO, CliIoError } from "./io.ts";
import { report } from "./report.ts";
import { present } from "./render/text.ts";
import { cached, summary, statusNotes } from "./repository.ts";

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
        notes: statusNotes(current.health, last, overlay),
      };
  }
  const project = yield* workingTree(root);
  const { repository, snapshot } = yield* guide(project, null, null);
  if (!repository?.health) return yield* new CliIoError({ message: "Missing repository health" });
  const current = { ...repository, health: repository.health };
  const { head } = project;
  const generated = (yield* head.runtime.run(head.snapshot.generated, ".")).value;
  const missing = generated.filter((item) => !item.entry).map((item) => item.path);
  const result = summary(current, last, snapshot, overlay);
  const notes = statusNotes(current.health, last, overlay);
  if (!missing.length) return { snapshot, repository: result, notes };
  const next_action =
    "Missing generated input · " +
    missing.join(", ") +
    ". Run the repository's generator and rerun tenet check --all --mechanical.";
  return { snapshot, repository: { ...result, next_action }, notes };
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

const pathStatus = Effect.fnUntraced(function* (
  root: string,
  history: History,
  raw: string,
  format: "text" | "json",
) {
  const project = yield* workingTree(root);
  const { head } = project;
  const path = yield* head.snapshot.file.input(raw);
  const nominated = head.policy.contracts.some((c) => c.example && governed(c)(path));
  const latest = nominated ? yield* history.latestSummary() : null;
  const last = latest?.snapshot === head.snapshot.id ? yield* history.read(latest.run) : null;
  const result = yield* guide(project, path, last);
  if (result.mode === "repository") return yield* new CliIoError({ message: "Missing guide" });
  const edit_footprint = prioritizeEdits(result.guide.edit_footprint);
  return present({ ...result, guide: { ...result.guide, edit_footprint } }, format);
});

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
    yield* io.out(yield* pathStatus(root, history, action.path, action.format));
    return 0 as const;
  }
  const { notes, ...result } = yield* repository(root, history, action.strict);
  const current = result.repository;
  const next_action =
    action.format === "text" ? [...notes, current.next_action].join("\n") : current.next_action;
  const view = {
    schema: "tenet.status/2",
    mode: "repository",
    snapshot: result.snapshot,
    repository: { ...current, next_action },
  } as const;
  yield* io.out(present(view, action.format));
  if (action.strict && invalid(result.repository)) return 1 as const;
  return 0 as const;
});
