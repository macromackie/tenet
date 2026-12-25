import { expect, test } from "bun:test";
import { author, authorBudget } from "../src/incidents/author.ts";

const path = "package/units.py";
const task = {
  files: { [path]: "# blank\n".repeat(20000) + "count = 1\n", "package/tests/test_units.py": "count = 1" },
  request: "Return a positive even count.",
  example: "assert count > 0",
  changes: {},
  contracts: {},
  check: "hidden assertion",
};
const empty = { search: [], read: [], edits: [], probe: "" };
const edit = (replace: string, to: string) => ({ path, replace, with: to });

test("the author can inspect a distant definition and recover from a failed example and a stale edit", async () => {
  const result = await author(task, performance.now() + 10000, 0.01, {
    async submit(input) {
      expect(JSON.stringify(input)).not.toContain(task.check);
      const { last, matches, excerpts, exampleResult } = input;
      const answer = <T extends object>(action: T) => ({ cost: 0.01, answer: { ...empty, ...action } });
      if (!last) return answer({ search: ["count ="] });
      if (last.searched?.length) {
        expect(matches).toContain("package/units.py:20001 count = 1");
        return answer({ read: [`${path}:20001-20020`] });
      }
      if (last.probe) {
        expect(last.probe.output).toBe("0");
        expect(exampleResult.ok).toBe(false);
        expect(last.applied).toEqual([path]);
        return answer({ edits: [edit("count = 0", "count = 2"), edit("count = 1", "count = 4")] });
      }
      if (last.error) {
        expect(last.applied).toEqual([]);
        expect(excerpts[0]!.text).toContain("count = 0");
        return answer({ edits: [edit("count = 0", "count = 4")] });
      }
      if (last.applied.length) return answer({});
      expect(excerpts[0]!.text).toContain("count = 1");
      return answer({ edits: [edit("count = 1", "count = 0")], probe: "print(count)" });
    },
    async execute(files, script) {
      const count = files[path]!.trimEnd().at(-1)!;
      return { ok: script !== task.example || count !== "0", output: count };
    },
  });
  expect(result.done).toBe(true);
  expect(result.files[path]!.slice(-10)).toBe("count = 4\n");
  expect(result.cost).toBeCloseTo(0.06);
});

test("invalid edits cannot change tests and review spending can stop the next model call", async () => {
  const result = await author(task, performance.now() + 10000, authorBudget.cost - 0.001, {
    async submit() {
      return {
        cost: 0.01,
        answer: { ...empty, edits: [{ path: "package/tests/test_units.py", replace: "1", with: "4" }] },
      };
    },
    async execute() {
      return { ok: true, output: "" };
    },
  });
  expect(result.stop).toBe("cost");
  expect(result.cost).toBe(0.01);
  expect(result.files).toEqual(task.files);
});

test("an empty answer cannot finish a broken example or extend a deadline", async () => {
  const tools = {
    async submit() {
      return { cost: 0, answer: empty };
    },
    async execute() {
      return { ok: false, output: "AssertionError" };
    },
  };
  const stuck = await author(task, performance.now() + 10000, 0, tools);
  expect(stuck.done).toBe(false);
  expect(stuck.steps).toHaveLength(authorBudget.turns);
  const expired = await author(task, performance.now() - 1, 0, tools);
  expect(expired.stop).toBe("time");
  expect(expired.steps).toHaveLength(0);
});

test("a passing example alone cannot finish a new request, but a sound inherited edit can stand", async () => {
  const tools = {
    async submit() {
      return { cost: 0, answer: empty };
    },
    async execute() {
      return { ok: true, output: "" };
    },
  };
  const blank = await author(task, performance.now() + 10000, 0, tools);
  expect(blank.stop).toBe("turns");
  expect(blank.steps[0]!.error).toContain("No code changed");
  const existing = await author(
    { ...task, changes: { [path]: "+count = 2" } },
    performance.now() + 10000,
    0,
    tools,
  );
  expect(existing.done).toBe(true);
  expect(existing.steps).toHaveLength(1);
});

test("a probe that failed to run does not undo an edit or hide the failure", async () => {
  const result = await author(task, performance.now() + 10000, 0, {
    async submit({ last }) {
      if (!last)
        return {
          cost: 0,
          answer: { ...empty, edits: [edit("count = 1", "count = 2")], probe: "print(count)" },
        };
      expect(last.applied).toEqual([path]);
      expect(last.error).toContain("Probe failed");
      return { cost: 0, answer: empty };
    },
    async execute(_, script) {
      if (script !== task.example) throw new Error("No container available");
      return { ok: true, output: "" };
    },
  });
  expect(result.done).toBe(true);
  expect(result.files[path]).toEndWith("count = 2\n");
});

test("only a review of the completed batch can clear a Python submission", async () => {
  const reviews: string[] = [];
  const session = {
    base: { [path]: "count = 0" },
    async review(files: Record<string, string>) {
      reviews.push(files[path]!);
      return { clear: true, cost: 0.04, feedback: "Pass" };
    },
  };
  const draft = { ...task, files: { [path]: "count = 1" }, changes: { [path]: "+count = 1" }, session };
  const result = await author(draft, performance.now() + 10000, 0, {
    async submit({ independent, review, last }) {
      if (independent) {
        expect(review).toBeUndefined();
        return { cost: 0.01, answer: { ...empty, probe: "print(count)" } };
      }
      if (last?.probe) return { cost: 0.01, answer: { ...empty, edits: [edit("1", "2")] } };
      return { cost: 0.01, answer: empty };
    },
    async execute() {
      return { ok: true, output: "1" };
    },
  });
  expect(result.files[path]).toBe("count = 2");
  expect(result.done).toBe(false);
  expect(reviews).toEqual(["count = 1"]);
});

test("an empty Python draft only starts review when its author requests verification of a change", async () => {
  const reviewed: string[] = [];
  const files = { [path]: "count = 1" };
  const session = {
    base: files,
    async review(current: Record<string, string>) {
      reviewed.push(current[path]!);
      return { clear: true, cost: 0.05, feedback: "Pass" };
    },
  };
  const result = await author({ ...task, files, session }, performance.now() + 10000, 0, {
    async submit({ last, review }) {
      if (!last) return { cost: 0.01, answer: { ...empty, edits: [edit("1", "3")] } };
      if (!review) return { cost: 0.01, answer: { ...empty, edits: [edit("3", "4")], verify: true } };
      return { cost: 0.01, answer: empty };
    },
    async execute() {
      return { ok: true, output: "" };
    },
  });
  expect(reviewed).toEqual(["count = 4"]);
  expect(result.done).toBe(true);
  expect(result.cost).toBeCloseTo(0.08);
});
