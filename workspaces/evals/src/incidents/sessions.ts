import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { requireAccess } from "@tenet/cli/reviewer";
import { changed, changedFiles, type Files, withDraft } from "../cases.ts";
import { authorModel } from "../model.ts";
import { inParallel } from "../parallel.ts";
import { incomplete, type Session, sessionBudget } from "../turn.ts";
import {
  type Arm,
  compare,
  followUp,
  sessionFlags,
  reviewer,
  type Round,
  runSessions,
  scoreSession,
} from "../sessions.ts";
import { type Case, selectIncidents, verify } from "./cases.ts";
import { execute, loadSource } from "./environment.ts";
import {
  attempt,
  captureDraft,
  type Capture,
  contractsFor,
  inputs,
  makeDraft,
  requestFor,
} from "./experiment.ts";
import { sessionReport } from "./report.ts";

type Job = {
  task: Case;
  source?: Exclude<Parameters<typeof makeDraft>[2], "natural"> | undefined;
  capture?: Capture | undefined;
};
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

type Start = {
  base: Files;
  draft?: Awaited<ReturnType<typeof makeDraft>> | undefined;
  capture?: Capture | undefined;
};

async function prepare({ task, source, capture }: Job): Promise<Start> {
  const base = await loadSource(task);
  const draft = source ? await makeDraft(task, base, source, capture) : undefined;
  return { base, draft, capture };
}

type Follow = NonNullable<Case["next"]>[number];

// Direct reviews of the untouched draft get the same checkout as the assisted author.
export function reviewCheckout(task: Case, base: Files, follow?: Follow): Files {
  const request =
    requestFor(task, follow) + "\n\n## Public example\n\n```python\n" + task.example + "\n```\n";
  return { ...base, ...contractsFor(task, "session"), "REQUEST.md": request };
}

// Give both authors the same kind of feedback. Tracebacks can contain hidden assertions.
function repairRequest(task: Case, { stop, checks }: Awaited<ReturnType<typeof attempt>>["result"]) {
  if (stop !== "finished") return;
  const failed = [];
  if (!checks.requested.ok) failed.push("the requested behavior");
  if (!checks.preserved.ok) failed.push("existing behavior outside the request");
  if (failed.length)
    return `${task.request}\n\nThe submitted change failed checks for ${failed.join(" and ")}. Find and fix the gap.`;
}

async function sessions(task: Case, start: Start, binary: string, index: number) {
  async function stage(arm: Arm, task: Case, { base, draft, capture }: Start, follow?: Follow) {
    const files = draft?.files ?? base;
    const rounds: Round[] = [];
    const run = (session: Session) =>
      attempt(task, files, {
        base,
        session,
        resume: capture,
        next: follow,
      });

    async function assisted() {
      const checkout = reviewCheckout(task, base, follow);
      return withDraft(checkout, changedFiles({ from: base, to: files }), ({ root }) =>
        run({ review: reviewer(binary, root, files, rounds) }),
      );
    }

    const outcome = arm === "alone" ? await run({}) : await assisted();
    async function grade(reviewed: Files) {
      const checks = !changed(outcome.files, reviewed).length
        ? outcome.result.checks
        : await verify(reviewed, task, follow);
      return { changes: changedFiles({ from: files, to: reviewed }), checks, correct: checks.correct };
    }
    // The original revision fails the request. Already solved follow-ups skip this stage.
    const scores = await scoreSession(outcome.result, rounds, grade, draft?.result.checks.correct ?? false);
    return { files: outcome.files, result: { ...outcome.result, ...scores } };
  }

  // Compare the first attempts back to back, before either author starts more work.
  const submissions = await compare(index, (arm) => stage(arm, task, start));
  const outcomes = await compare(index, async (arm) => {
    const { files, result: first } = submissions[arm];
    const request = repairRequest(task, first);
    let repair = null;
    if (request) {
      const retry = await stage(arm, { ...task, request }, { base: start.base, draft: submissions[arm] });
      repair = retry.result;
    }
    const next = [];
    for (const follow of task.next ?? []) {
      next.push(
        await followUp(
          follow.request,
          first,
          async () => (await execute(files, follow.check)).ok,
          () => stage(arm, task, { base: files }, follow),
        ),
      );
    }
    return { first, repair, next };
  });
  return { ...(start.draft && { draft: start.draft.result }), ...outcomes };
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ...sessionFlags,
      set: { type: "string" },
      partial: { type: "boolean" },
      accepted: { type: "boolean" },
      starters: { type: "boolean" },
      drafts: { type: "string" },
      capture: { type: "boolean" },
    },
  });
  const path = values.drafts;
  const frozen = path !== undefined;
  if (values.starters && (values.capture || frozen || values.partial))
    throw new Error("Use --starters with a PR draft or its --accepted correction.");
  if ([values.partial, values.accepted, frozen, values.capture].filter(Boolean).length > 1)
    throw new Error("Choose one of --partial, --accepted, --capture and --drafts.");
  if (values.save && existsSync(values.save))
    throw new Error("Save the results to a new file to preserve the drafts and earlier trials.");
  if (values.capture) {
    if (!values.save || values.tenet || values.repeat !== "1")
      throw new Error("Use --capture with --save, without binaries or repeats.");
    const selected = selectIncidents(values.set, positionals, false);
    await requireAccess();
    const captures = await inParallel(
      selected,
      async (task) => {
        const base = await loadSource(task);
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
  const kind = values.partial ? "partial" : values.accepted ? "accepted" : undefined;
  const jobs: Job[] = frozen
    ? frozenDrafts(await Bun.file(path).json(), values.set, positionals)
    : selectIncidents(values.set, positionals, !!values.partial).map((task) => ({
        task,
        source: kind ?? (task.review ? "review" : undefined),
      }));

  if (values.starters && jobs.some(({ task }) => !task.review))
    throw new Error("Use --starters with --set review or named PR cases.");

  // Only supplied diffs share an edit. Each author starts fresh on the original source otherwise.
  const drafts = new Map<Job, ReturnType<typeof prepare>>();
  function shared(job: Job) {
    if (!drafts.has(job)) drafts.set(job, prepare(job));
    return drafts.get(job)!;
  }
  // Reject a bad draft anywhere in the selection before starting paid work.
  if (frozen || jobs.some(({ task }) => task.review))
    await inParallel(jobs, shared, { "at-once": values["at-once"] });
  const rows = await runSessions(jobs, values, async (job, binary, index) => {
    // Certify the original fixture. Swap only the rules used for this session.
    const task = { ...job.task };
    if (values.starters) delete task.contract;
    const result = await sessions(task, await shared(job), binary, index);
    const { name, repo, before, set, request } = task;
    return {
      name,
      repo,
      before,
      ...(task.review && !frozen && { review: task.review, after: task.after }),
      set,
      request,
      tests: task.tests,
      model: authorModel,
      contracts: contractsFor(task, "session"),
      budget: sessionBudget,
      partial: kind === "partial",
      accepted: kind === "accepted",
      frozen: frozen || job.source === "review",
      captured: !!job.capture,
      followUps: task.next?.length ?? 0,
      ...result,
    };
  });
  console.log(sessionReport(rows));
}
