import { expect, test } from "bun:test";
import { author, authorBudget } from "../src/incidents/author.ts";

const path = "package/units.py";
const base = {
  [path]: "# blank\n".repeat(20000) + "count = 1\n",
  "package/tests/test_units.py": "count = 1",
};
const task = {
  files: base,
  base,
  request: "Return a positive even count.",
  example: "assert count > 0",
  contracts: {},
  check: "hidden assertion",
};
const edit = (replace: string, to: string) => ({ path, replace, with: to });

test("the author can inspect a distant definition and recover from a failed example and a stale edit", async () => {
  const result = await author(task, performance.now() + 10000, 0.01, {
    async submit(input) {
      expect(JSON.stringify(input)).not.toContain(task.check);
      const { last, matches, excerpts, exampleResult } = input;
      const answer = <T extends object>(action: T) => ({ cost: 0.01, answer: action });
      if (!last) return answer({ search: ["count ="] });
      if (last.searched?.length) {
        expect(matches).toContain("package/units.py:20001 count = 1");
        return answer({ read: [`${path}:20001-20020`] });
      }
      if (last.error) {
        expect(last.applied).toEqual([]);
        expect(last.probe?.output).toBe("0");
        expect(excerpts[0]!.text).toContain("count = 0");
        return answer({ edits: [edit("count = 0", "count = 4")] });
      }
      if (last.probe) {
        expect(last.probe.output).toBe("0");
        expect(exampleResult.ok).toBe(false);
        expect(last.applied).toEqual([path]);
        return answer({ edits: [edit("count = 0", "count = 2"), edit("count = 1", "count = 4")] });
      }
      if (last.applied.length) return answer({ finish: true });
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

test("authors can find, read and update a public type stub with its implementation", async () => {
  const stub = "package/units.pyi";
  const files = { ...base, [stub]: "count: str" };
  const references = { "docs/units.rst": "Count the units." };
  const input = { ...task, base: files, files, references };
  const result = await author(input, performance.now() + 10000, 0, {
    async submit({ last, matches, excerpts, paths }) {
      if (!last) {
        expect(paths).not.toContain("docs/units.rst");
        return { cost: 0, answer: { search: ["count:", "units"], read: [stub] } };
      }
      if (last.applied.length) return { cost: 0, answer: { finish: true } };
      if (last.searched?.length) {
        expect(matches).toContain(stub + ":1 count: str");
        expect(matches).toContain("docs/units.rst:1 Count the units.");
        return {
          cost: 0,
          answer: { read: [path, path + ":20001", "package/tests/test_units.py", "docs/units.rst"] },
        };
      }
      expect(excerpts.map((part) => part.text)).toContain("Count the units.");
      expect(excerpts.find((part) => part.path === stub)?.text).toBe("count: str");
      const edits = [edit("count = 1", "count = 4"), { path: stub, replace: "str", with: "int" }];
      return { cost: 0, answer: { edits } };
    },
    async execute() {
      return { ok: true, output: "" };
    },
  });
  expect(result.done).toBe(true);
  expect(result.files[stub]).toBe("count: int");
  expect(Object.keys(result.files)).not.toContain("docs/units.rst");
});

test("invalid edits cannot change tests and review spending can stop the next model call", async () => {
  const result = await author(task, performance.now() + 10000, authorBudget.cost - 0.001, {
    async submit() {
      return {
        cost: 0.01,
        answer: { edits: [{ path: "package/tests/test_units.py", replace: "1", with: "4" }] },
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

test("an author cannot submit a broken example or extend a deadline", async () => {
  const tools = {
    async submit() {
      return { cost: 0, answer: { finish: true } };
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

test("a sound inherited edit still needs an explicit submission", async () => {
  const tools = {
    async submit() {
      return { cost: 0, answer: { finish: true } };
    },
    async execute() {
      return { ok: true, output: "" };
    },
  };
  const blank = await author(task, performance.now() + 10000, 0, tools);
  expect(blank.stop).toBe("turns");
  expect(blank.steps[0]!.error).toContain("No code changed");
  const existing = await author(
    { ...task, files: { ...base, [path]: "count = 2" } },
    performance.now() + 10000,
    0,
    {
      ...tools,
      async submit({ last }) {
        return { cost: 0, answer: last ? { finish: true } : {} };
      },
    },
  );
  expect(existing.done).toBe(true);
  expect(existing.steps).toHaveLength(2);
});

test("a probe that failed to run does not undo an edit or hide the failure", async () => {
  const result = await author(task, performance.now() + 10000, 0, {
    async submit({ last }) {
      if (!last)
        return {
          cost: 0,
          answer: { edits: [edit("count = 1", "count = 2")], probe: "print(count)" },
        };
      expect(last.applied).toEqual([path]);
      expect(last.error).toContain("Probe failed");
      return { cost: 0, answer: { finish: true } };
    },
    async execute(_, script) {
      if (script !== task.example) throw new Error("No container available");
      return { ok: true, output: "" };
    },
  });
  expect(result.done).toBe(true);
  expect(result.files[path]).toEndWith("count = 2\n");
});

test("a premature Python submission can recover by checking and reviewing the edited files", async () => {
  const reviews: string[] = [];
  const session = {
    async review(files: Record<string, string>) {
      reviews.push(files[path]!);
      return { clear: true, cost: 0.04, feedback: "Pass" };
    },
  };
  const draft = { ...task, base: { [path]: "count = 0" }, files: { [path]: "count = 1" }, session };
  const probe = "assert count % 2 == 0";
  const result = await author(draft, performance.now() + 10000, 0, {
    async submit({ independent, review, last, changes, excerpts }) {
      if (!last) {
        expect(independent).toBeUndefined();
        expect(review).toBeUndefined();
        return { cost: 0.01, answer: { probe, verify: true } };
      }
      if (!excerpts.length) return { cost: 0.01, answer: { read: [path] } };
      if (last?.error) return { cost: 0.01, answer: { probe: "@rerun", verify: true } };
      if (last?.probe && !last.probe.ok) {
        expect(last.probe.output).toBe("AssertionError");
        expect(last.original?.ok).toBe(true);
        expect(last.script).toBe(probe);
        return { cost: 0.01, answer: { edits: [edit("1", "2")] } };
      }
      expect(changes[path]).toContain("count = 2");
      if (last?.applied.length) {
        expect(last.probe).toBeUndefined();
        expect(last.original).toBeUndefined();
        expect(last.script).toBe(probe);
        expect(review).toBeUndefined();
      } else {
        expect(last?.probe?.ok).toBe(true);
        expect(last?.script).toBe(probe);
        expect(review).toBe("Pass");
      }
      return { cost: 0.01, answer: { finish: true } };
    },
    async execute(files, script) {
      if (script !== task.example) expect(script).toBe(probe);
      const ok = script === task.example || files[path] !== "count = 1";
      return { ok, output: ok ? "" : "AssertionError" };
    },
  });
  expect(result.files[path]).toBe("count = 2");
  expect(result.done).toBe(true);
  expect(reviews).toEqual(["count = 1", "count = 2"]);
});

test("after a cutoff the author can send a small fix, its check and a review request together", async () => {
  const reviewed: string[] = [];
  const files = { [path]: "count = 1" };
  const checking = Promise.withResolvers<void>();
  const reviewing = Promise.withResolvers<void>();
  const session = {
    async review(current: Record<string, string>) {
      reviewed.push(current[path]!);
      reviewing.resolve();
      await checking.promise;
      return { clear: true, cost: 0.05, feedback: "Pass" };
    },
  };
  const result = await author({ ...task, base: files, files, session }, performance.now() + 10000, 0, {
    async submit({ last, review }) {
      if (!last) return { cost: 0.01, answer: { edits: [edit("1", "3")] } };
      if (last.applied.length && !review)
        return { cost: 0.01, stopReason: "length", error: "Output cut short." };
      if (last.cutoff)
        return {
          cost: 0.01,
          answer: { edits: [edit("3", "4")], probe: "assert count == 4", verify: true },
        };
      expect(last.probe?.ok).toBe(true);
      expect(review).toBe("Pass");
      return { cost: 0.01, answer: { finish: true } };
    },
    async execute(current) {
      if (current[path] === "count = 4") {
        checking.resolve();
        await reviewing.promise;
      }
      return { ok: true, output: "" };
    },
  });
  expect(reviewed).toEqual(["count = 4"]);
  expect(result.done).toBe(true);
  expect(result.cost).toBeCloseTo(0.09);
});
