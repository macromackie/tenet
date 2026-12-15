import { Effect } from "effect";
import { migration } from "../guide/index.ts";
import { workingTree } from "./working-tree.ts";
import { applySync, planSync } from "../packs/index.ts";
import type { Action } from "./definitions.ts";
import { CliIO } from "./io.ts";
import { present } from "./render/text.ts";

export const sync = Effect.fnUntraced(function* (action: Extract<Action, { cmd: "sync" }>) {
  const io = yield* CliIO;
  const root = yield* io.cwd;
  const project = yield* workingTree(root);
  const plan = yield* planSync(project.head);
  const legacy = plan.legacy ?? (yield* migration(project.head));
  let outcome = plan.before === plan.after ? "dry-run, unchanged" : "dry-run, would update";
  if (!action.dryRun && plan.blocking_conflicts.length) outcome = "blocked, unchanged";
  else if (!action.dryRun) outcome = yield* applySync(root, plan);
  if (action.format === "text") yield* io.out(`tenet.toml (${outcome})\n`);
  const result = { ...plan, schema: "tenet.sync/2", ...(legacy ? { legacy } : {}) };
  yield* io.out(present(result, action.format));
  if (!action.dryRun && plan.blocking_conflicts.length) return 1 as const;
  return 0 as const;
});
