// Compare complete repair sessions on one draft, including the wait for each CLI command.
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { issuesFile } from "@tenet/cli/cli";
import { freeze } from "@tenet/cli/git";
import { tenetFolder } from "@tenet/cli/memory";
import { MODELS, requireAccess } from "@tenet/cli/reviewer";
import { applyChanges, changedFiles, type Files, withDraft } from "../cases.ts";
import { inParallel, repeatCount } from "../parallel.ts";
import { median } from "../report.ts";
import { watchTrace } from "../review.ts";
import { failures } from "./project.ts";
import { assess, assignment, attempt, correct, edit, handoff, publicInput, sessionBudget } from "./run.ts";
import { findWorkflow, sessionWorkflows, type Workflow } from "./sets.ts";

export type Binaries = { baseline: string; candidate: string };
const arms = ["alone", "baseline", "candidate"] as const;
type Arm = (typeof arms)[number];

export const comparisonOptions = {
  baseline: { type: "string" },
  candidate: { type: "string" },
  repeat: { type: "string", default: "1" },
  "at-once": { type: "string", default: "2" },
  save: { type: "string" },
} as const;

export function binaries(values: { baseline?: string | undefined; candidate?: string | undefined }) {
  if (!values.candidate || !values.baseline)
    throw new Error("Pass --candidate and --baseline with the paths to two compiled Tenet binaries.");
  const paths = { candidate: resolve(values.candidate), baseline: resolve(values.baseline) };
  function version(path: string) {
    const { success, stdout } = Bun.spawnSync([path, "--version"]);
    if (!success || !stdout.toString().startsWith("tenet "))
      throw new Error(`Expected a Tenet binary at ${path}`);
    return stdout.toString().trim();
  }
  const versions = { candidate: version(paths.candidate), baseline: version(paths.baseline) };
  return { paths, versions };
}

export async function review(
  binary: string,
  root: string,
  reply: string,
  stopAt: number,
  history: { tree: string; status: number; unfinished: string[] }[],
) {
  const started = performance.now();
  using snapshot = freeze(root);
  const { tree } = snapshot;
  const home = tenetFolder(root);
  const issues = issuesFile(home);
  const readTrace = watchTrace(home);
  const command = [binary];
  if (reply) command.push("reply", "--", reply);
  const timeout = Math.ceil(stopAt - performance.now());
  const child = timeout > 0 ? Bun.spawn(command, { cwd: root, stderr: "pipe", timeout }) : undefined;
  const [stdout, stderr, status] = child
    ? await Promise.all([child.stdout.text(), child.stderr.text(), child.exited])
    : (["", "Review timed out.", 2] as const);
  const seconds = (performance.now() - started) / 1000;
  // The author gets the printed words but cannot open files in this checkout.
  let feedback = stdout + stderr;
  if (stdout.includes(`Read ${relative(root, issues)} before editing.`) && existsSync(issues))
    feedback += "\n" + (await Bun.file(issues).text());
  const trace = readTrace();
  const requests = trace?.agents.flatMap((agent) => agent.calls) ?? [];
  const cost = requests.reduce((sum, call) => sum + (call.cost ?? 0), 0);
  const retries = requests.filter((call) => call.again).length;
  const unfinished: string[] = [];
  if (trace) {
    if (trace.tree !== tree) unfinished.push("The review covered a different tree.");
    if (trace.unfinished !== 0) unfinished.push("The review did not finish.");
    if (
      status === 0 &&
      (trace.open !== 0 || !trace.contracts.length || trace.contracts.some((c) => c.result !== "kept"))
    )
      unfinished.push("The CLI passed without clearing every contract.");
  } else {
    // An exact reuse with no model calls writes no trace.
    const reused = history.some((r) => r.tree === tree && r.status === status && !r.unfinished.length);
    if (!reused || !feedback.includes("tree " + tree.slice(0, 7))) unfinished.push("No review of this tree.");
  }
  if (status !== 0 && status !== 1) unfinished.push("No verdict.");
  const clear = status === 0 && !unfinished.length;
  return {
    tree,
    reply,
    feedback,
    status,
    cost,
    seconds,
    unfinished,
    clear,
    trace,
    calls: requests.length,
    retries,
  };
}

type Round = Awaited<ReturnType<typeof review>> & { files: Files };

export async function sessions(work: Workflow, binaries: Binaries, index: number, editor = edit) {
  const { project, task } = work;
  const job = assignment(work);

  function assisted(binary: string, rounds: Round[]) {
    return withDraft(job.base, job.draft, async ({ root }) => {
      let current = job.draft;
      return attempt(job, editor, {
        async review(files, stopAt, reply) {
          applyChanges(root, changedFiles({ from: current, to: files }));
          current = files;
          const result = await review(binary, root, reply, stopAt, rounds);
          rounds.push({ ...result, files });
          return result;
        },
      });
    });
  }

  async function run(arm: Arm) {
    const rounds: Round[] = [];
    const initial = arm === "alone" ? await attempt(job, editor, {}) : await assisted(binaries[arm], rounds);
    // Only final verification counts against an author's time. Audit earlier reviews after the clock stops.
    const reviews = [];
    for (const { files, ...result } of rounds) {
      const checks = await assess(job, files);
      const works = correct(checks);
      const falseGreen = result.status === 0 && (!result.clear || !works);
      reviews.push({ ...result, ...checks, correct: works, falseGreen });
    }
    // A later explanation or refactor cannot earn first-try credit for an earlier working repair.
    const repaired = reviews.findIndex((r) => r.correct);
    const first = {
      ...initial.result,
      reviews,
      repair: repaired > 0 ? repaired + 1 : null,
      clearedRepair: repaired > 0 ? reviews[repaired]!.clear : null,
      chargedSeconds: initial.result.passed ? initial.result.seconds : sessionBudget.seconds,
    };
    const alreadySolved =
      first.passed && !(await failures(initial.files, [task.next.example, ...task.next.verify])).length;
    const next =
      first.passed && !alreadySolved
        ? (await attempt(handoff(job, task, initial.files), editor, {})).result
        : undefined;
    return { first, alreadySolved, next };
  }

  const order: Arm[] = index % 2 ? ["candidate", "baseline"] : ["baseline", "candidate"];
  order.splice(index % 3, 0, "alone");
  const outcomes = {} as Record<Arm, Awaited<ReturnType<typeof run>>>;
  for (const arm of order) outcomes[arm] = await run(arm);
  return {
    name: task.name,
    set: work.set,
    project: project.name,
    clean: !task.fix.length,
    input: publicInput(job, task),
    model: editor === edit ? MODELS.review : undefined,
    budget: sessionBudget,
    order,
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
      `  ${reviews.length} reviews, ${green} false greens, ${incomplete} incomplete. ${requests} review model calls including ${retries} retries. Median wait: ${median(initial).toFixed(1)}s first review, ${median(wait).toFixed(1)}s all rechecks.`,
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
  const repeat = repeatCount(values.repeat);
  const set = values.set ?? (positionals.length ? "all" : "original");
  const choices = sessionWorkflows.filter((w) => set === "all" || set === w.set);
  if (!choices.length) throw new Error("Use --set original, fresh, large or all.");
  const selected = positionals.length ? positionals.map((name) => findWorkflow(name, choices)) : choices;
  const { paths, versions } = binaries(values);
  await requireAccess();
  const results = await inParallel(
    Array.from({ length: repeat }, (_, trial) =>
      selected.map((work, index) => ({ work, index, trial })),
    ).flat(),
    async ({ work, index, trial }) => {
      const result = await sessions(work, paths, index + trial);
      console.log(result.name, ...arms.map((a) => `${a} ${result[a].first.passed ? "pass" : "fail"}`));
      return { ...result, versions, trial: trial + 1 };
    },
    values,
  );
  for (const [set, trials] of Map.groupBy(results, (r) => r.set)) {
    console.log(`${set}: ${trials.length} trials on ${new Set(trials.map((r) => r.name)).size} workflows`);
    report(trials);
  }
  if (
    results.some((r) =>
      arms.some((a) => {
        const { first, next } = r[a];
        return (
          first.reviews.some((s) => s.unfinished.length) ||
          first.steps.at(-1)?.error ||
          next?.steps.at(-1)?.error
        );
      }),
    )
  )
    process.exitCode = 2;
}
