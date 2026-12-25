import { parseArgs } from "node:util";
import { changed, changedFiles, type Files, withDraft } from "../cases.ts";
import { authorModel } from "../model.ts";
import { type Session, sessionBudget } from "../turn.ts";
import {
  type Arm,
  type Binaries,
  compare,
  comparisonOptions,
  followUp,
  reviewer,
  type Round,
  runSessions,
  scoreSession,
} from "../sessions.ts";
import { type Case, selectIncidents, verify } from "./cases.ts";
import { execute, loadSource } from "./environment.ts";
import { attempt, makeDraft, sessionContracts } from "./experiment.ts";

async function prepare(task: Case, kind: Parameters<typeof makeDraft>[2]) {
  const base = await loadSource(task.repo, task.source, task.before);
  const draft = await makeDraft(task, base, kind);
  const request = task.request + "\n\n## Public example\n\n```python\n" + task.example + "\n```\n";
  const checkout = { ...base, ...sessionContracts, "REQUEST.md": request };
  return { base, checkout, draft };
}

async function sessions(
  task: Case,
  start: Awaited<ReturnType<typeof prepare>>,
  paths: Binaries,
  index: number,
) {
  const { base, checkout, draft } = start;
  async function run(arm: Arm) {
    const rounds: Round[] = [];
    const initial = await withDraft(checkout, draft.result.changes, async (snapshot) => {
      const session: Session & { base: Files } = { base };
      if (arm !== "alone") session.review = reviewer(paths[arm], snapshot.root, draft.files, rounds);
      return attempt(task, draft.files, Object.fromEntries(snapshot.diffs(5)), { session });
    });

    async function grade(files: Files) {
      let checks = draft.result.checks;
      if (changed(draft.files, files).length) {
        checks = changed(initial.files, files).length ? await verify(files, task) : initial.result.checks;
      }
      return { changes: changedFiles({ from: draft.files, to: files }), checks, correct: checks.correct };
    }
    const scores = await scoreSession(initial.result, rounds, grade, draft.result.checks.correct);
    const first = { ...initial.result, ...scores };
    const next = [];
    for (const follow of task.next ?? []) {
      const outcome = await followUp(
        first,
        async () => (await execute(initial.files, follow.check)).ok,
        () => attempt(task, initial.files, {}, { session: { base: initial.files }, next: follow }),
      );
      if (outcome) next.push({ request: follow.request, ...outcome });
    }
    return { first, next };
  }

  const { order, ...outcomes } = await compare(index, run);
  return { order, draft: draft.result, ...outcomes };
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ...comparisonOptions,
      set: { type: "string" },
      partial: { type: "boolean" },
      accepted: { type: "boolean" },
    },
  });
  if (values.partial && values.accepted) throw new Error("Choose --partial or --accepted.");
  const kind = values.partial ? "partial" : values.accepted ? "accepted" : "natural";
  const selected = selectIncidents(values.set, positionals, !!values.partial);

  // Repeated trials share the same first author's work, including empty or unfinished drafts.
  const drafts = new Map<Case, ReturnType<typeof prepare>>();
  await runSessions(selected, values, async (task, paths, index) => {
    if (!drafts.has(task)) drafts.set(task, prepare(task, kind));
    const result = await sessions(task, await drafts.get(task)!, paths, index);
    const { name, repo, before, set, request } = task;
    return {
      name,
      repo,
      before,
      set,
      request,
      model: authorModel,
      budget: sessionBudget,
      partial: kind === "partial",
      accepted: kind === "accepted",
      followUps: task.next?.length ?? 0,
      ...result,
    };
  });
}
