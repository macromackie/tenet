import { parseArgs } from "node:util";
import { withDraft } from "../cases.ts";
import { authorModel } from "../model.ts";
import { median } from "../report.ts";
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
    const follow = await followUp(
      first,
      async () => !(await failures(initial.files, [task.next.example, ...task.next.verify])).length,
      () => attempt(handoff(job, task, initial.files), editor, {}),
    );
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
  // Failures still count toward the number of completions required to reach each percentile.
  const rank = (fraction: number) => Math.ceil(results.length * fraction) - 1;
  for (const arm of arms) {
    const stages = results.map((r) => r[arm].first);
    const completed = stages.filter((s) => s.passed);
    const passed = completed.length;
    const both = results.filter((r) => r[arm].next?.passed).length;
    const already = results.filter((r) => r[arm].alreadySolved).length;
    const reviews = stages.flatMap((s) => s.reviews);
    const timeouts = stages.filter((s) => s.timedOut).length;
    const owners = stages.filter((s) => s.stop === "owner").length;
    const times = stages.map((s) => s.chargedSeconds).sort((a, b) => a - b);
    const cost = stages.reduce((total, s) => total + s.cost, 0);
    const each = passed ? `, $${(cost / passed).toFixed(3)} per completion` : "";
    console.log(
      `${arm}: ${passed}/${results.length} verified, ${both}/${passed - already} follow-ups passed, ${already} already solved. ${timeouts} timeouts, ${owners} escalations. Median ${median(times).toFixed(1)}s, p90 ${times[rank(0.9)]!.toFixed(1)}s. $${cost.toFixed(3)}${each}.`,
    );
    if (arm === "alone") continue;
    const counts = completed.map((s) => s.reviews.length).sort((a, b) => a - b);
    const by = [1, 2, 3].map((n) => counts.filter((c) => c <= n).length);
    const repairs = stages.filter((s) => s.repair !== null);
    const cleared = repairs.filter((s) => s.clearedRepair).length;
    const missing = stages.filter((s) => !s.reviews[0]?.correct && s.repair === null).length;
    const green = reviews.filter((r) => r.falseGreen).length;
    const incomplete = reviews.filter((r) => r.unfinished.length).length;
    const tail = stages.filter((s) => s.reviews.length > 3).length;
    const initial = stages.map((s) => s.reviews[0]?.seconds ?? 0);
    const wait = stages.map((s) => s.reviews.slice(1).reduce((sum, r) => sum + r.seconds, 0));
    const requests = reviews.reduce((sum, r) => sum + r.calls, 0);
    const retries = reviews.reduce((sum, r) => sum + r.retries, 0);
    console.log(
      `  Verified by call 1/2/3: ${by.join("/")} of ${results.length}. ${tail} reached call 4. ${cleared}/${repairs.length} first working repairs cleared immediately. ${missing} never reached a working repair.`,
    );
    console.log(
      `  Calls to verified submission: median ${counts[rank(0.5)] ?? "unreached"}, p90 ${counts[rank(0.9)] ?? "unreached"}.`,
    );
    console.log(
      `  ${reviews.length} reviews, ${green} false greens, ${incomplete} incomplete. ${requests} review model calls including ${retries} retries. Median duration: ${median(initial).toFixed(1)}s first review, ${median(wait).toFixed(1)}s all rechecks.`,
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
  if (!choices.length) throw new Error("Use --set original, fresh, large or all.");
  const selected = positionals.length ? positionals.map((name) => findWorkflow(name, choices)) : choices;
  const results = await runSessions(selected, values, sessions);
  for (const [set, trials] of Map.groupBy(results, (r) => r.set)) {
    console.log(`${set}: ${trials.length} trials on ${new Set(trials.map((r) => r.name)).size} workflows`);
    report(trials);
  }
}
