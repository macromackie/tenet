import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { requireAccess } from "@tenet/cli/reviewer";
import { changed, changedFiles, type Files, withDraft } from "../cases.ts";
import { authorModel } from "../model.ts";
import { inParallel } from "../parallel.ts";
import { incomplete, type Session, sessionBudget } from "../turn.ts";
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
import { attempt, captureDraft, type Capture, contractsFor, inputs, makeDraft } from "./experiment.ts";
import { sessionReport } from "./report.ts";

type Job = { task: Case; source: Parameters<typeof makeDraft>[2]; capture?: Capture | undefined };
type Frozen = Pick<Case, "name" | "repo" | "before" | "request"> & {
  changes: Files;
  capture?: Capture;
  inputs?: string;
};

export function frozenDrafts(entries: unknown, set: string | undefined, names: string[]) {
  if (!Array.isArray(entries) || !entries.length) throw new Error("Supply a nonempty array of drafts.");
  const drafts = new Map<string, Frozen>();
  for (const entry of entries as Frozen[]) {
    if (typeof entry?.name !== "string" || !entry.name) throw new Error("Each draft needs an incident name.");
    if (drafts.has(entry.name)) throw new Error(`Duplicate draft for ${entry.name}.`);
    drafts.set(entry.name, entry);
  }
  const selected = selectIncidents(set, set || names.length ? names : [...drafts.keys()], false);
  return selected.map((task) => {
    const draft = drafts.get(task.name);
    if (!draft) throw new Error(`Missing draft for ${task.name}.`);
    if (draft.repo !== task.repo || draft.before !== task.before || draft.request !== task.request)
      throw new Error(`Different repository, commit or request for ${task.name}.`);
    const { changes, capture } = draft;
    if (
      !changes ||
      typeof changes !== "object" ||
      Array.isArray(changes) ||
      (!capture && !Object.keys(changes).length)
    )
      throw new Error(`Supply changed files for ${task.name}.`);
    if ((capture || draft.inputs) && (!capture || inputs(task, { changes, capture }) !== draft.inputs))
      throw new Error(`Different inputs or changed capture for ${task.name}.`);
    return { task, source: changes, capture };
  });
}

async function prepare({ task, source, capture }: Job) {
  const base = await loadSource(task.repo, task.source, task.before);
  const draft = await makeDraft(task, base, source, capture);
  const request = task.request + "\n\n## Public example\n\n```python\n" + task.example + "\n```\n";
  const checkout = { ...base, ...contractsFor(task, "session"), "REQUEST.md": request };
  return { base, checkout, draft, capture };
}

async function sessions(
  task: Case,
  start: Awaited<ReturnType<typeof prepare>>,
  paths: Binaries,
  index: number,
  authorLed: boolean,
) {
  const { base, checkout, draft, capture } = start;
  const resume = (session: Session) =>
    attempt(task, draft.files, { base, session: { ...session, authorLed }, resume: capture });
  const followUps = (task.next ?? []).map((follow) => ({
    request: follow.request,
    run: followUp(
      async (files) => (await execute(files, follow.check)).ok,
      (files) => attempt(task, files, { session: {}, next: follow }),
    ),
  }));

  async function run(arm: Arm) {
    const rounds: Round[] = [];
    const initial =
      arm === "alone"
        ? await resume({})
        : await withDraft(checkout, draft.result.changes, ({ root }) =>
            resume({ review: reviewer(paths[arm], root, draft.files, rounds) }),
          );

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
    for (const follow of followUps) {
      const outcome = await follow.run(arm, first, initial.files);
      if (outcome) next.push({ request: follow.request, ...outcome });
    }
    return { first, next };
  }

  const { order, ...outcomes } = await compare(index, run);
  return { order, authorLed, draft: draft.result, ...outcomes };
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ...comparisonOptions,
      set: { type: "string" },
      partial: { type: "boolean" },
      accepted: { type: "boolean" },
      drafts: { type: "string" },
      capture: { type: "boolean" },
      "author-led": { type: "boolean", default: false },
    },
  });
  const path = values.drafts;
  const frozen = path !== undefined;
  if (values["author-led"] && !frozen) throw new Error("Use --author-led with --drafts.");
  if ([values.partial, values.accepted, frozen, values.capture].filter(Boolean).length > 1)
    throw new Error("Choose one of --partial, --accepted, --capture and --drafts.");
  if ((frozen || values.capture) && values.save && existsSync(values.save))
    throw new Error("Save the results to a new file to preserve the drafts and earlier trials.");
  if (values.capture) {
    if (!values.save || values.baseline || values.candidate || values.repeat !== "1")
      throw new Error("Use --capture with --save, without binaries or repeats.");
    const selected = selectIncidents(values.set, positionals, false);
    await requireAccess();
    const captures = await inParallel(
      selected,
      async (task) => {
        const base = await loadSource(task.repo, task.source, task.before);
        const draft = await captureDraft(task, base);
        console.log(task.name, draft.capture.stop, Object.keys(draft.changes).length, "files");
        return draft;
      },
      values,
    );
    process.exit(
      incomplete(
        [],
        captures.map((row) => row.capture),
      )
        ? 2
        : 0,
    );
  }
  const kind = values.partial ? "partial" : values.accepted ? "accepted" : "natural";
  const jobs: Job[] = frozen
    ? frozenDrafts(await Bun.file(path).json(), values.set, positionals)
    : selectIncidents(values.set, positionals, !!values.partial).map((task) => ({ task, source: kind }));

  // Repeated trials share the same first author's work, including empty or unfinished drafts.
  const drafts = new Map<Job, ReturnType<typeof prepare>>();
  function shared(job: Job) {
    if (!drafts.has(job)) drafts.set(job, prepare(job));
    return drafts.get(job)!;
  }
  // Reject a bad draft anywhere in the selection before starting paid work.
  if (frozen) await inParallel(jobs, shared, { "at-once": values["at-once"] });
  const rows = await runSessions(jobs, values, async (job, paths, index) => {
    const { task } = job;
    const result = await sessions(task, await shared(job), paths, index, values["author-led"]);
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
      frozen,
      captured: !!job.capture,
      followUps: task.next?.length ?? 0,
      ...result,
    };
  });
  console.log(sessionReport(rows));
}
