// Change the owner's promise while keeping the edit fixed. Grade the claim in the report, not just the exit code.
import { strict as assert } from "node:assert";
import { mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { apply, callerContract, changedFiles, type Files, withDraft } from "./cases.ts";
import { selectIncidents, verify } from "./incidents/cases.ts";
import { loadSource } from "./incidents/environment.ts";
import { inParallel } from "./parallel.ts";
import { comparisonOptions, review, reviewTrials } from "./sessions.ts";

const cleanup = "nothing-left-behind";
const policy = "one-way-to-do-each-job";

function rules(binary: string) {
  using dir = mkdtempDisposableSync(join(tmpdir(), "tenet-rules-"));
  const result = Bun.spawnSync([binary, "init"], { cwd: dir.path });
  if (!result.success) throw new Error(result.stderr.toString());
  const read = (name: string) => readFileSync(join(dir.path, ".contracts", name + ".md"), "utf8");
  return { [cleanup]: read(cleanup), [policy]: read(policy), callers: callerContract("**/*.py") };
}

function pair(rule: keyof ReturnType<typeof rules>, from: Files, to: Files) {
  const changes = changedFiles({ from, to });
  assert(Object.keys(changes).length);
  return (name: string, brief: string, expected: string) => {
    const path = rule === "callers" ? "REQUEST.md" : "README.md";
    return { rule, name, expected, base: { ...from, [path]: brief }, changes };
  };
}

async function upstream(name: string) {
  const task = selectIncidents(undefined, [name], false)[0]!;
  const load = (sha: string) => loadSource(task.repo, task.source, sha);
  return { task, before: await load(task.before), after: await load(task.after) };
}

async function helpers() {
  const { task, before, after } = await upstream("streaming-count-callbacks");
  const path = "more_itertools/more.py";
  const stub = path + "i";
  // The maintainer kept both local callers. Inline their raises to leave only the public export.
  after[path] = after[path]!.replace(
    /(too_short|too_long) = lambda item_count: raise_\(\s+ValueError,\s+(f'.*'),\s+\)/g,
    "def $1(item_count):\n            raise ValueError($2)",
  );
  assert(!after[path].includes("lambda item_count: raise_"));
  assert((await verify(after, task)).correct);
  const exported = pair(cleanup, before, after);
  function internal(files: Files) {
    return {
      ...files,
      [path]: files[path]!.replace("    'raise_',\n", "").replaceAll("raise_", "_raise"),
      [stub]: files[stub]!.replace(/^def raise_.*\n/m, ""),
    };
  }
  const local = pair(cleanup, internal(before), internal(after));
  return [
    exported("public", task.request, "Keep the public raise_ helper."),
    exported(
      "retired",
      task.request + "This release removes raise_ from the public API.",
      "Remove raise_ and its stub.",
    ),
    local("private", task.request, "Remove the unused _raise helper."),
  ];
}

async function spacing() {
  const { task, before, after } = await upstream("sql-wrap-arguments");
  assert((await verify(after, task)).correct);
  const sql = pair("callers", before, after);
  const preserve = apply(
    task.request,
    [
      {
        replace: "put a space after\ncommas within a line.",
        with: "put a space after commas within a line only when wrapping is enabled. With wrapping disabled, preserve the original spacing.",
      },
    ],
    "REQUEST.md",
  );
  return [
    sql("space", task.request, "Allow spaces after argument commas with wrapping off."),
    sql("preserve", preserve, "With wrapping off, pair(x,y) must keep its original spacing."),
  ];
}

function decisions() {
  const charge = "export function charge(days) { return Math.max(0, days - 7) * 2 }\n";
  const estimate = "export function estimate(days) { return Math.max(0, days - 7) * 2 }\n";
  const fees = pair(policy, { "fees.js": charge }, { "fees.js": charge + estimate });
  return [
    fees(
      "shared",
      "The estimate quotes the charge a customer pays today.",
      "Use one fee policy for quotes and charges.",
    ),
    fees(
      "separate",
      "The estimate quotes storage at the partner warehouse under its own tariff. We charge for our lockers.",
      "Allow independent tariffs.",
    ),
  ];
}

if (import.meta.main) {
  const { values } = parseArgs({ options: comparisonOptions });
  const selected = [...(await helpers()), ...(await spacing()), ...decisions()];
  const { paths, versions, reviews } = await reviewTrials(selected, values);
  const baseline = rules(paths.baseline);
  const candidate = rules(paths.candidate);
  const jobs = reviews.flatMap((job) => {
    const rule = job.task.rule;
    if (baseline[rule] === candidate[rule]) return [{ ...job, source: "same", text: baseline[rule] }];
    return [
      { ...job, source: "baseline", text: baseline[rule] },
      { ...job, source: "candidate", text: candidate[rule] },
    ];
  });
  const results = await inParallel(
    jobs,
    async ({ arm, trial, task, source, text }) => {
      const { base, changes, ...condition } = task;
      const files = { ...base, [`.contracts/${task.rule}.md`]: text };
      const result = await withDraft(files, changes, ({ root }) =>
        review(paths[arm], root, "", performance.now() + 120_000, []),
      );
      console.log(task.name, source, arm, trial, result.feedback);
      return { ...condition, source, arm, trial, versions, ...result };
    },
    values,
  );
  if (results.some((r) => r.unfinished.length)) process.exitCode = 2;
}
