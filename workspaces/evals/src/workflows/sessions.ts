import { parseArgs } from "node:util";
import { withDraft } from "../cases.ts";
import { authorModel } from "../model.ts";
import { bundleReport } from "../report.ts";
import {
  type Arm,
  compare,
  followUp,
  reviewer,
  type Round,
  runSessions,
  scoreSession,
  sessionFlags,
} from "../sessions.ts";
import { sessionBudget } from "../turn.ts";
import { failures } from "./project.ts";
import { assess, assignment, attempt, correct, edit, handoff, publicInput } from "./run.ts";
import { findWorkflow, sessionWorkflows, type Workflow } from "./sets.ts";

export async function sessions(work: Workflow, binary: string, index: number, editor = edit) {
  const { project, task } = work;
  const clean = !task.fix.length;

  async function stage(arm: Arm, job: ReturnType<typeof assignment>, draftCorrect: boolean) {
    const rounds: Round[] = [];
    const { files, result } =
      arm === "alone"
        ? await attempt(job, editor, {})
        : await withDraft(job.base, job.draft, ({ root }) =>
            attempt(job, editor, { review: reviewer(binary, root, job.draft, rounds) }),
          );
    const scores = await scoreSession(
      result,
      rounds,
      async (reviewed) => {
        const checks = await assess(job, reviewed);
        return { ...checks, correct: correct(checks) };
      },
      draftCorrect,
    );
    return { files, result: { ...result, ...scores } };
  }

  async function run(arm: Arm) {
    const job = assignment(work, arm);
    const { files, result: first } = await stage(arm, job, clean);
    const { request, example, verify } = task.next;
    const next = await followUp(
      request,
      first,
      async () => !(await failures(files, [example, ...verify])).length,
      () => stage(arm, handoff(job, task, files), false),
    );
    return { input: publicInput(job, task), first, next: [next] };
  }

  const outcomes = await compare(index, run);
  return {
    name: task.name,
    set: work.set,
    project: project.name,
    clean,
    model: editor === edit ? authorModel : undefined,
    budget: sessionBudget,
    ...outcomes,
  };
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { ...sessionFlags, set: { type: "string" } },
  });
  if (new Set(positionals).size !== positionals.length) throw new Error("Select each workflow only once.");
  const set = values.set ?? (positionals.length ? "all" : "original");
  const choices = sessionWorkflows.filter((w) => set === "all" || set === w.set);
  if (!choices.length) throw new Error("Use --set original, fresh, large, dispatch or all.");
  const selected = positionals.length ? positionals.map((name) => findWorkflow(name, choices)) : choices;
  const results = await runSessions(selected, values, sessions);
  for (const [set, trials] of Map.groupBy(results, (r) => r.set)) {
    console.log(`${set}: ${trials.length} trials on ${new Set(trials.map((r) => r.name)).size} workflows`);
    console.log(bundleReport(trials));
  }
}
