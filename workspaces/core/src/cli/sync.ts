import { Effect } from "effect";
import { openProject } from "../contracts/index.ts";
import { applySync, planSync, standards } from "../packs/index.ts";
import type { Action } from "./definitions.ts";
import { CliIO } from "./io.ts";
import { present } from "./render/text.ts";

export const sync = Effect.fnUntraced(function* (action: Extract<Action, { cmd: "sync" }>) {
  const io = yield* CliIO;
  const root = yield* io.cwd;
  const project = yield* openProject({ root, base: null, overlay: [], cache: null }, standards);
  const plan = yield* planSync(project.head);
  let outcome = plan.before === plan.after ? "dry-run, unchanged" : "dry-run, would update";
  if (!action.dryRun) outcome = yield* applySync(root, plan);
  if (action.format === "text") yield* io.out(`tenet.toml (${outcome})\n`);
  yield* io.out(present(plan, action.format));
  return 0 as const;
});
