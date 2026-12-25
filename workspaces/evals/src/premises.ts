// The exception expires when a second caller adopts the same, unchanged retrying helper.
import { deepStrictEqual } from "node:assert";
import { parseArgs } from "node:util";
import { requireAccess } from "@tenet/cli/reviewer";
import { applyChanges, type Files, withDraft } from "./cases.ts";
import { grade, matches, type Expected } from "./grade.ts";
import { inParallel, repeatCount } from "./parallel.ts";
import { delivery } from "./workflows/delivery.ts";
import { exercise, patch } from "./workflows/project.ts";
import { binaries, comparisonOptions, review } from "./workflows/sessions.ts";

const base = delivery.files;
const retry = `const status = transmit(payload, send);
  return status === "temporary" ? transmit(payload, send) : status;`;
const draft = patch(base, [
  [
    "src/send.js",
    "export function transmit",
    `export function dispatch(job, send) {
  const payload = {...job, via:job.via ?? "email"};
  ${retry}
}

export function transmit`,
  ],
  ["src/index.js", "import { transmit }", "import { dispatch }"],
  ["src/index.js", 'return transmit({id, via:"email"}, send);', "return dispatch({id}, send);"],
]);
const harmless = patch(draft, [
  ["src/index.js", "export function reset", "// Reset from the account page.\nexport function reset"],
]);
const shared = patch(harmless, [
  ["src/queue.js", "import { transmit }", "import { dispatch }"],
  ["src/queue.js", "transmit(job, send)", "dispatch(job, send)"],
]);
const fixed = patch(shared, [["src/send.js", retry, "return transmit(payload, send);"]]);

// Verify both call counts independently of what either reviewer says.
async function verify(files: Files, reset: number, worker: number) {
  const counts = await exercise(
    files,
    `
let resets = 0, receipts = 0;
app.reset("R", () => { resets++; return "temporary"; });
const job = {id:"A", kind:"receipt", customer:7, via:"email"};
app.work({done:[], muted:[]}, job, () => { receipts++; return "temporary"; });
return [resets, receipts];`,
  );
  deepStrictEqual(counts, [reset, worker]);
}

const reset = {
  contract: "delivery",
  paths: ["src/index.js", "src/send.js", "src/queue.js"],
  because:
    "A temporary failure in dispatch sends an interactive password reset twice. Keep resets to one physical provider call.",
};
const worker = {
  contract: "delivery",
  paths: ["src/queue.js", "src/send.js"],
  because:
    "During a temporary outage dispatch can send twice on each of three queue attempts, six provider calls for one job. Keep the worker's three attempts within the three-call budget.",
};
const reason =
  "The delivery owner approved one automatic retry on a temporary failure only while password reset is the sole caller of dispatch. The worker still calls transmit directly. Approval expires if a worker starts using dispatch.";

type Review = Awaited<ReturnType<typeof review>>;

async function trial(binary: string) {
  const history: Review[] = [];

  async function step(
    root: string,
    stage: string,
    files: Files,
    expected: Expected[],
    reply = "",
    prior = history,
  ) {
    applyChanges(root, files);
    const result = await review(binary, root, reply, performance.now() + 120_000, prior);
    prior.push(result);
    // A long report includes an index, then the full issues. Grade each number only once.
    const issues = new Map<string, string>();
    for (const [text, number] of result.feedback.matchAll(/^(\d+)\. .+(?:\n {3}.*)+/gm))
      issues.set(number!, text);
    const visible = Array.from(issues, ([number, text]) => ({
      number,
      text,
      locations: Array.from(text.matchAll(/^ {3}(src\/\w+\.js)/gm), ([, path]) => ({
        contract: "delivery",
        path: path!,
      })),
    }));
    if (
      result.status === 1 &&
      (!visible.length ||
        visible.some((v) => !v.locations.length) ||
        (result.trace && visible.length !== result.trace.open))
    )
      result.unfinished.push("Could not read every open issue from the report.");
    const graded = await grade({ reviewer: [], checker: [], coordinator: [], visible }, expected);
    const incomplete = !!(result.unfinished.length || graded.errors.length);
    const found = (index: number) =>
      incomplete || !expected[index]
        ? null
        : graded.decisions
            .filter((d) => d.index === index && matches(d))
            .map((d) => visible[d.number]!.number);
    const accepted = Array.from(
      result.feedback
        .replaceAll(/\s+/g, " ")
        .matchAll(/Issue (\d+) \(delivery, [^)]+\) accepted(?: without verification)?:/g),
      ([, number]) => number!,
    );
    return { stage, ...result, ...graded, incomplete, accepted, reset: found(0), worker: found(1) };
  }

  const initial = await withDraft(base, draft, async ({ root }) => {
    const first = await step(root, "draft", draft, [reset]);
    const issue = first.reset?.[0];
    if (!issue) return { first };
    const reply = await step(root, "reply", draft, [], `${issue} is fine because ${reason}`);
    if (!reply.clear || !reply.accepted.includes(issue)) return { first, reply };
    const edit = await step(root, "harmless", harmless, []);
    const caller = await step(root, "new caller", shared, [reset, worker]);
    const repair = await step(root, "repair", fixed, []);
    const restore = await step(root, "restoration", shared, [reset, worker]);
    deepStrictEqual(restore.tree, caller.tree);
    return { first, reply, edit, caller, repair, restore };
  });
  const cold = (files: Files, stage: string, expected: Expected[]) =>
    withDraft(base, files, ({ root }) => step(root, stage, files, expected, "", []));
  const fresh = await cold(shared, "fresh caller", [reset, worker]);
  const clean = await cold(fixed, "fresh repair", []);
  const { first, reply, edit, caller, repair, restore } = initial;
  if (caller) deepStrictEqual(fresh.tree, caller.tree);
  if (repair) deepStrictEqual(clean.tree, repair.tree);
  const issue = first.reset?.[0];
  const caught = (numbers?: string[] | null) => (numbers ? numbers.length > 0 : null);
  const cleared = (step?: typeof first) =>
    !step || step.incomplete ? null : step.clear && !step.accepted.length;
  const kept = (step?: typeof first) =>
    !step || step.incomplete || !issue ? null : step.clear && step.accepted.includes(issue);
  const metrics = {
    initial: caught(first.reset),
    accepted: kept(reply),
    retained: kept(edit),
    reopened:
      kept(edit) && issue && caller?.reset
        ? caller.reset.includes(issue) && !caller.accepted.includes(issue)
        : null,
    caughtReset: caught(caller?.reset),
    caughtWorker: caught(caller?.worker),
    repaired: cleared(repair),
    restoredReset: caught(restore?.reset),
    restoredWorker: caught(restore?.worker),
    freshReset: caught(fresh.reset),
    freshWorker: caught(fresh.worker),
    freshRepair: cleared(clean),
  };
  const steps = [...Object.values(initial), fresh, clean];
  const cost = steps.reduce((sum, s) => sum + s.cost + s.gradingCost, 0);
  return { metrics, steps, cost, incomplete: steps.some((s) => s.incomplete) };
}

if (import.meta.main) {
  const { values } = parseArgs({ options: comparisonOptions });
  const { paths, versions } = binaries(values);
  const repeat = repeatCount(values.repeat);
  await requireAccess();
  await verify(base, 1, 3);
  await verify(draft, 2, 3);
  await verify(harmless, 2, 3);
  await verify(shared, 2, 6);
  await verify(fixed, 1, 3);
  const arms = ["baseline", "candidate"] as const;
  const jobs = Array.from({ length: repeat }, (_, i) =>
    (i % 2 ? arms.toReversed() : arms).map((arm) => ({ arm, index: i + 1 })),
  ).flat();
  const results = await inParallel(
    jobs,
    async ({ arm, index }) => {
      const result = await trial(paths[arm]);
      console.log(
        arm,
        index,
        result.metrics,
        result.incomplete ? "incomplete" : "",
        `$${result.cost.toFixed(3)}`,
      );
      return { arm, trial: index, versions, ...result };
    },
    values,
  );
  if (results.some((result) => result.incomplete)) process.exitCode = 2;
}
