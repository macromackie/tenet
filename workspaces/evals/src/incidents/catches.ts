import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { requireAccess } from "@tenet/cli/reviewer";
import { applyPatch } from "diff";
import pairs from "../../studies/catches.json";
import { changedFiles, withDraft, type Files } from "../cases.ts";
import { inParallel, repeatCount } from "../parallel.ts";
import { binaryVersion, reviewer, sessionFlags, trials } from "../sessions.ts";
import { sessionBudget } from "../turn.ts";
import { incidents } from "./cases.ts";
import { execute, loadSource } from "./environment.ts";
import { restore } from "./experiment.ts";
import { reviewCheckout } from "./sessions.ts";

const { values } = parseArgs({ options: sessionFlags });
if (!values.save || existsSync(values.save)) throw new Error("Use --save with a new file.");
if (!values.tenet) throw new Error("Pass --tenet with the path to a compiled Tenet binary.");
const binary = resolve(values.tenet);
const version = binaryVersion(binary);
const repeat = repeatCount(values.repeat);
const available = incidents();

// Verify every archived tree and its caller before paying for any reviews.
async function prepare({ name, problem, parent, revision, probe, versions }: (typeof pairs)[number]) {
  const task = available.find((item) => item.name === name);
  assert(task && task.before === parent && (revision === task.review || revision === task.after), name);
  const check = probe ?? task.next?.[0]?.check;
  assert(check && versions.length === 2, name);
  const base = await loadSource(task);
  const checkout = reviewCheckout(task, base);
  const draft = await loadSource(task, revision);
  const snapshots = [];
  for (const [index, { tree, patches }] of versions.entries()) {
    const changes: Files = {};
    for (const { file, patch } of patches) {
      const text = applyPatch(draft[file]!, patch);
      assert(typeof text === "string", file);
      changes[file] = text;
    }
    const files = restore(draft, changes);
    const diff = changedFiles({ from: base, to: files });
    await withDraft(checkout, diff, async (snapshot) => assert.equal(snapshot.tree, tree, name));
    const caller = await execute(files, check);
    assert.equal(caller.ok, index === 1, name);
    if (!caller.ok) assert.match(caller.output, /^AssertionError(:|$)/m, name);
    snapshots.push({ tree, files, diff, caller });
  }
  return { name, problem, checkout, snapshots };
}

const jobs = await inParallel(pairs, prepare, { "at-once": values["at-once"] });
await requireAccess();
await inParallel(
  trials(jobs, repeat),
  async ({ task: { name, problem, checkout, snapshots }, trial }) => {
    const first = snapshots[0]!;
    return withDraft(checkout, first.diff, async ({ root }) => {
      const run = reviewer(binary, root, first.files, []);
      const reviews = [];
      // Keep session history even when Tenet missed the fault on the first tree.
      for (const { tree, files, caller } of snapshots) {
        const review = await run(files, performance.now() + sessionBudget.seconds * 1000, "");
        assert.equal(review.tree, tree, name);
        if (review.unfinished.length) process.exitCode = 2;
        reviews.push({ caller, ...review });
      }
      console.log(
        name,
        trial,
        ...reviews.map((r) => (r.unfinished.length ? "unfinished" : r.clear ? "clear" : "open")),
      );
      return { name, problem, version, trial, reviews };
    });
  },
  values,
);
