// Compare complete repair sessions on one draft, including the wait for each CLI command.
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { issuesFile } from "@tenet/cli/cli";
import { freeze } from "@tenet/cli/git";
import { tenetFolder } from "@tenet/cli/memory";
import { MODELS, requireAccess } from "@tenet/cli/reviewer";
import { applyChanges, changedFiles, type Files, withDraft } from "../cases.ts";
import { inParallel } from "../parallel.ts";
import { median } from "../report.ts";
import { watchTrace } from "../review.ts";
import { failures } from "./project.ts";
import {
  assess,
  assignment,
  attempt,
  budget,
  edit,
  findWorkflow,
  handoff,
  publicInput,
  repairs,
  workflows,
} from "./run.ts";

type Binaries = { baseline: string; candidate: string };
const arms = ["alone", "baseline", "candidate"] as const;
type Arm = (typeof arms)[number];

async function review(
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
  let cost = 0;
  const unfinished: string[] = [];
  if (trace) {
    for (const agent of trace.agents) for (const call of agent.calls) cost += call.cost ?? 0;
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
  return { tree, reply, feedback, status, cost, seconds, unfinished, clear };
}

type Round = Awaited<ReturnType<typeof review>> & { files: Files };

export async function sessions(
  work: ReturnType<typeof findWorkflow>,
  binaries: Binaries,
  index: number,
  editor = edit,
) {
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
      const faulty = checks.failed.length || checks.requested.length || checks.lost.length;
      const falseGreen = result.status === 0 && (!result.clear || !!faulty);
      reviews.push({ ...result, ...checks, falseGreen });
    }
    const first = { ...initial.result, reviews };
    const alreadySolved =
      first.passed && !(await failures(initial.files, [task.next.example, ...task.next.verify])).length;
    const next =
      first.passed && !alreadySolved
        ? (await attempt(handoff(job, task, initial.files), editor)).result
        : undefined;
    return { first, alreadySolved, next };
  }

  const order: Arm[] = index % 2 ? ["candidate", "baseline"] : ["baseline", "candidate"];
  order.splice(index % 3, 0, "alone");
  const outcomes = {} as Record<Arm, Awaited<ReturnType<typeof run>>>;
  for (const arm of order) outcomes[arm] = await run(arm);
  return {
    name: task.name,
    project: project.name,
    clean: !task.fix.length,
    input: publicInput(job, task),
    model: editor === edit ? MODELS.review : undefined,
    budget: { ...budget, repairs },
    order,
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
    const green = stages.flatMap((s) => s.reviews).filter((r) => r.falseGreen).length;
    const timeouts = stages.filter((s) => s.timedOut).length;
    const times = stages.map((s) => (s.passed ? s.seconds : budget.seconds)).sort((a, b) => a - b);
    const p90 = times[Math.ceil(times.length * 0.9) - 1]!;
    const cost = stages.reduce((total, s) => total + s.cost, 0);
    const each = passed ? `, $${(cost / passed).toFixed(3)} per completion` : "";
    console.log(
      `${arm}: ${passed}/${results.length} verified, ${both}/${passed - already} follow-ups passed, ${already} already solved. ${green} false greens, ${timeouts} timeouts. Median ${median(times).toFixed(1)}s, p90 ${p90.toFixed(1)}s. $${cost.toFixed(3)}${each}.`,
    );
  }
  for (const arm of ["baseline", "alone"] as const) {
    const wins = results.filter((r) => r.candidate.first.passed && !r[arm].first.passed).length;
    const losses = results.filter((r) => !r.candidate.first.passed && r[arm].first.passed).length;
    console.log(
      `Candidate vs ${arm}: ${wins} wins, ${losses} losses, ${results.length - wins - losses} ties.`,
    );
  }
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      candidate: { type: "string" },
      baseline: { type: "string" },
      "at-once": { type: "string", default: "2" },
      save: { type: "string" },
    },
  });
  if (!values.candidate || !values.baseline)
    throw new Error("Pass --candidate and --baseline with the paths to two compiled Tenet binaries.");
  if (new Set(positionals).size !== positionals.length) throw new Error("Select each workflow only once.");
  const binaries = { candidate: resolve(values.candidate), baseline: resolve(values.baseline) };
  function version(path: string) {
    const { success, stdout } = Bun.spawnSync([path, "--version"]);
    if (!success || !stdout.toString().startsWith("tenet "))
      throw new Error(`Expected a Tenet binary at ${path}`);
    return stdout.toString().trim();
  }
  const versions = { candidate: version(binaries.candidate), baseline: version(binaries.baseline) };
  const selected = positionals.length ? positionals.map(findWorkflow) : workflows;
  await requireAccess();
  const results = await inParallel(
    selected.map((work, index) => ({ work, index })),
    async ({ work, index }) => {
      const result = await sessions(work, binaries, index);
      console.log(result.name, ...arms.map((a) => `${a} ${result[a].first.passed ? "pass" : "fail"}`));
      return { ...result, versions };
    },
    values,
  );
  report(results);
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
