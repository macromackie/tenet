import { parseArgs } from "node:util";
import { withDraft } from "../cases.ts";
import { authorModel } from "../model.ts";
import { convergence, timing } from "../report.ts";
import {
  type Arm,
  arms,
  type Binaries,
  compare,
  comparisonOptions,
  followUp,
  reviewer,
  type Round,
  runSessions,
  scoreSession,
} from "../sessions.ts";
import { sessionBudget } from "../turn.ts";
import { failures } from "./project.ts";
import { assess, sessionAssignment, attempt, correct, edit, handoff, publicInput } from "./run.ts";
import { findWorkflow, sessionWorkflows, type Workflow } from "./sets.ts";

export async function sessions(work: Workflow, binaries: Binaries, index: number, editor = edit) {
  const { project, task } = work;
  const job = sessionAssignment(work);
  const runFollowUp = followUp(
    async (files) => !(await failures(files, [task.next.example, ...task.next.verify])).length,
    (files) => attempt(handoff(job, task, files), editor, {}),
  );

  function assisted(binary: string, rounds: Round[]) {
    return withDraft(job.base, job.draft, ({ root }) =>
      attempt(job, editor, { review: reviewer(binary, root, job.draft, rounds) }),
    );
  }

  async function run(arm: Arm) {
    const rounds: Round[] = [];
    const initial = arm === "alone" ? await attempt(job, editor, {}) : await assisted(binaries[arm], rounds);
    const scores = await scoreSession(initial.result, rounds, async (files) => {
      const checks = await assess(job, files);
      return { ...checks, correct: correct(checks) };
    });
    const first = { ...initial.result, ...scores };
    const follow = await runFollowUp(arm, first, initial.files);
    return { first, alreadySolved: follow?.alreadySolved ?? false, next: follow?.result };
  }

  const outcomes = await compare(index, run);
  return {
    name: task.name,
    set: work.set,
    project: project.name,
    clean: !task.fix.length,
    input: publicInput(job, task),
    model: editor === edit ? authorModel : undefined,
    budget: sessionBudget,
    ...outcomes,
  };
}

type Trial = Awaited<ReturnType<typeof sessions>>;

function report(results: Trial[]) {
  for (const arm of arms) {
    const stages = results.map((r) => r[arm].first);
    const passed = stages.filter((s) => s.passed).length;
    const both = results.filter((r) => r[arm].next?.passed).length;
    const already = results.filter((r) => r[arm].alreadySolved).length;
    const reviews = stages.flatMap((s) => s.reviews);
    const timeouts = stages.filter((s) => s.stop === "time").length;
    const owners = stages.filter((s) => s.stop === "owner").length;
    const times = stages.map((s) => s.chargedSeconds);
    const cost = stages.reduce((total, s) => total + s.cost, 0);
    const each = passed ? `, $${(cost / passed).toFixed(3)} per completion` : "";
    console.log(
      `${arm}: ${passed}/${results.length} verified, ${both}/${passed - already} follow-ups passed, ${already} already solved. ${timeouts} timeouts, ${owners} escalations. ${timing(times)}. $${cost.toFixed(3)}${each}.`,
    );
    if (arm === "alone") continue;
    const faulty = stages.filter((s) => s.reviews[0]?.correct === false);
    console.log(convergence(stages, faulty).join("\n"));
    const green = reviews.filter((r) => r.falseGreen).length;
    const incomplete = reviews.filter((r) => r.unfinished.length).length;
    const requests = reviews.reduce((sum, r) => sum + r.calls, 0);
    const retries = reviews.reduce((sum, r) => sum + r.retries, 0);
    console.log(
      `  ${reviews.length} reviews, ${green} false greens, ${incomplete} incomplete. ${requests} review model calls including ${retries} retries.`,
    );
  }
  for (const arm of ["baseline", "alone"] as const) {
    const wins = results.filter((r) => r.candidate.first.passed && !r[arm].first.passed).length;
    const losses = results.filter((r) => !r.candidate.first.passed && r[arm].first.passed).length;
    console.log(
      `Candidate vs ${arm}: ${wins} wins, ${losses} losses, ${results.length - wins - losses} ties.`,
    );
    const matched = results.filter((r) => r.candidate.next && r[arm].next);
    if (matched.length) {
      const passed = (a: Arm) => matched.filter((r) => r[a].next?.passed).length;
      console.log(
        `  On ${matched.length} matched follow-ups: candidate passed ${passed("candidate")}, ${arm} passed ${passed(arm)}.`,
      );
    }
  }
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { ...comparisonOptions, set: { type: "string" } },
  });
  if (new Set(positionals).size !== positionals.length) throw new Error("Select each workflow only once.");
  const set = values.set ?? (positionals.length ? "all" : "original");
  const choices = sessionWorkflows.filter((w) => set === "all" || set === w.set);
  if (!choices.length) throw new Error("Use --set original, fresh, large, dispatch or all.");
  const selected = positionals.length ? positionals.map((name) => findWorkflow(name, choices)) : choices;
  const results = await runSessions(selected, values, sessions);
  for (const [set, trials] of Map.groupBy(results, (r) => r.set)) {
    console.log(`${set}: ${trials.length} trials on ${new Set(trials.map((r) => r.name)).size} workflows`);
    report(trials);
  }
}
