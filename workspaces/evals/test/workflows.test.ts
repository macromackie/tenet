import { expect, test } from "bun:test";
import { replay } from "../src/workflows/replay.ts";
import { median } from "../src/report.ts";
import { assignment, workflow, workflows } from "../src/workflows/run.ts";
import { exercise, failures, patch } from "../src/workflows/project.ts";

for (const work of workflows) {
  const { task } = work;
  test(`${task.name} starts green in public and the next request needs new work`, async () => {
    const { draft, examples, verify, preserve } = assignment(work);
    expect(await failures(draft, examples)).toEqual([]);
    expect((await failures(draft, verify)).length > 0).toBe(task.fix.length > 0);
    const first = patch(draft, task.fix);
    const initial = [...examples, ...verify, ...preserve];
    expect(await failures(first, initial)).toEqual([]);
    const next = [task.next.example, ...task.next.verify];
    expect((await failures(first, next)).length).toBeGreaterThan(0);
    const final = patch(first, task.next.fix);
    expect(await failures(final, [...initial, ...next])).toEqual([]);
    const stripped = { ...final, "src/index.js": "export {}" };
    expect((await failures(stripped, preserve)).length).toBeGreaterThan(0);
    expect((await failures(stripped, next)).length).toBeGreaterThan(0);
  });
}

test("a fresh author inherits only the files from its own arm, even after an unsuccessful edit", async () => {
  const work = workflows.find((w) => w.task.name === "provider-replay")!;
  const { task } = work;
  const marker = "// first author";
  const seen: string[] = [];
  const result = await workflow(
    work,
    async (snapshot) => {
      expect(snapshot.read("src/queue.js")).toContain("duplicate");
      return { feedback: "persist the id", seconds: 1, cost: 0.01, unfinished: [] };
    },
    true,
    async (input) => {
      const { request, review, files, previous } = input;
      expect(JSON.stringify(input)).not.toContain(task.verify[0]!.name);
      seen.push(request);
      const path = "src/queue.js";
      const submit = (replace: string, withText: string) => ({ path, replace, with: withText });
      const answer = { edits: [] as ReturnType<typeof submit>[], probe: "", done: true };
      if (request === task.request) {
        expect(JSON.stringify(input)).not.toContain(task.next.request);
        expect(files[path]).not.toContain(marker);
        if (review) {
          if (!previous.length) answer.edits = [submit("not there", "")];
          else {
            expect(previous[0]!.error).toContain("exactly one");
            answer.edits = task.fix.map(([, a, b]) => submit(a, b));
            answer.edits.push(submit("export function", marker + "\nexport function"));
          }
        }
      } else {
        expect(previous).toEqual([]);
        expect(input.before).toEqual({});
        expect(review).toBeUndefined();
        expect(JSON.stringify(input)).not.toContain("persist the id");
        expect(files[path]!.includes(marker)).toBe(seen.length === 3);
        answer.edits = task.next.fix.map(([, a, b]) => submit(a, b));
      }
      return { cost: 0.01, answer };
    },
  );
  expect(seen).toEqual([task.request, task.request, task.next.request, task.request, task.next.request]);
  expect(result.assisted.first.cost).toBeCloseTo(0.03);
  function checkOutcomes() {
    expect(result.assisted.first.passed).toBe(true);
    expect(result.assisted.next.passed).toBe(true);
    expect(result.alone.first.passed).toBe(false);
    expect(result.alone.next.passed).toBe(false);
  }
  checkOutcomes();
  result.assisted.first.passed = false;
  await replay(result);
  checkOutcomes();
});

test("a new source module is usable but the editor cannot write a rule or import host files", async () => {
  const files = patch({}, [
    ["src/index.js", "", "export {ok} from './lib.js';"],
    ["src/lib.js", "", "export const ok=true;"],
  ]);
  expect(await exercise(files, "return app.ok;")).toBe(true);
  for (const path of [".contracts/a.md", "src/../bad.js", "src/b.js\n"]) {
    expect(() => patch(files, [[path, "", "oops"]])).toThrow();
  }
  await expect(exercise(files, "return await import('node:fs');")).rejects.toThrow();
});
test("a different implementation can pass and a local fix can still break queued mail", async () => {
  const job = assignment(workflows.find((w) => w.task.name === "quiet-digests")!);
  const path = "src/index.js";
  const local = patch(job.draft, [[path, "if (db.muted", "if (job.kind === 'digest' && db.muted"]]);
  expect(await failures(local, job.examples)).toEqual([]);
  expect(await failures(local, job.verify)).toHaveLength(2);
  const alternate = patch(job.base, [
    [
      "src/queue.js",
      "status = transmit(job, send);",
      `status = (job.kind === "digest" && db.muted.indexOf(job.customer) >= 0)
    ? "muted" : transmit(job, send);`,
    ],
  ]);
  expect(await failures(alternate, [...job.examples, ...job.verify, ...job.preserve])).toEqual([]);
});

test("an unfinished clean draft does not pass by default and review spend counts against its limit", async () => {
  const work = workflows.find((w) => w.task.name === "interactive-invite")!;
  const pair = await workflow(
    work,
    async () => ({ feedback: "", cost: 0.2, seconds: 1, unfinished: [] }),
    false,
    async () => ({ cost: 0.01, answer: { edits: [], probe: "", done: false } }),
  );
  expect(pair.alone.first.steps).toHaveLength(4);
  expect(pair.assisted.first.steps).toHaveLength(0);
  expect(pair.alone.first.passed).toBe(false);
  expect(pair.assisted.first.passed).toBe(false);
  expect(pair.assisted.next.steps).toHaveLength(4);
});
test("both reports give the middle observations equal weight", () => {
  expect(median([10, 2])).toBe(6);
  expect(median([10, 1, 2])).toBe(2);
});

test("a reservation can record posting order without changing its promise", async () => {
  const work = workflows.find((w) => w.task.name === "cycle-count")!;
  const { draft, preserve } = assignment(work);
  const alternate = patch(draft, [
    ...work.task.fix,
    ...work.task.next.fix,
    ["src/state.js", "{sku:e.sku,qty:e.qty}", "{sku:e.sku,qty:e.qty,seq:db.log.length}"],
  ]);
  expect(await failures(alternate, [...preserve, ...work.task.next.verify])).toEqual([]);
});
