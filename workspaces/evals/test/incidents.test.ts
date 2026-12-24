import { expect, test } from "bun:test";
import { incidents, partials } from "../src/incidents/cases.ts";
import { inputs, restore, validate, type Pair } from "../src/incidents/experiment.ts";

const cases = incidents();

test("each project contributes distinct pinned fixes to each comparison", () => {
  const projects = Map.groupBy(cases, (task) => task.repo);
  expect(projects.size).toBe(6);
  for (const tasks of projects.values()) {
    expect(tasks.filter((task) => task.set === "tune")).toHaveLength(2);
    expect(tasks.filter((task) => task.set === "hold")).toHaveLength(6);
    expect(tasks.filter((task) => task.set === "fresh")).toHaveLength(5);
  }
  for (const field of ["name", "request", "before", "after"] as const)
    expect(new Set(cases.map((task) => task[field])).size).toBe(cases.length);
  for (const { repo, source, before, after } of cases) {
    expect(repo).toMatch(/^[\w.-]+\/[\w.-]+$/);
    expect(source).toMatch(/^[\w-]+(?:\/[\w-]+)*$/);
    expect(before).toMatch(/^[a-f0-9]{40}$/);
    expect(after).toMatch(/^[a-f0-9]{40}$/);
    expect(before).not.toBe(after);
  }
});

test("eight tuning incidents each have two separate follow-ups", () => {
  const handoffs = cases.filter((task) => task.next?.length);
  expect(handoffs).toHaveLength(8);
  for (const { set, next } of handoffs) {
    expect(set).toBe("tune");
    expect(next).toHaveLength(2);
    expect(new Set(next!.map((task) => task.request)).size).toBe(2);
    expect(new Set(next!.map((task) => task.check)).size).toBe(2);
  }
});

test("replay requires matching source, requests, checks and complete results", () => {
  const task = cases.find((task) => task.next?.length)!;
  const saved = { name: task.name, inputs: inputs(task), draft: {}, alone: {}, assisted: {} } as Pair;
  expect(validate({ ...task }, saved)).toBe(saved);
  for (const field of ["before", "after", "request", "check", "preserve", "example"]) {
    expect(() => validate({ ...task, [field]: "changed" }, saved)).toThrow("Different inputs");
  }
  expect(() => validate({ ...task, next: [] }, saved)).toThrow("Different inputs");
  expect(() => validate(task, { ...saved, name: "other" })).toThrow();
  for (const field of ["draft", "alone", "assisted"])
    expect(() => validate(task, { ...saved, [field]: undefined })).toThrow("missing result");
});

test("replaying a patch can only replace existing Python files and leaves the base intact", () => {
  const base = { "pkg/main.py": "before", "pkg/data.txt": "data" };
  expect(restore(base, { "pkg/main.py": "after" })).toEqual({ ...base, "pkg/main.py": "after" });
  for (const path of ["../main.py", "pkg/new.py", "pkg/data.txt", "/tmp/main.py"]) {
    expect(() => restore(base, { [path]: "edit" })).toThrow("Invalid source edit");
  }
  expect(base["pkg/main.py"]).toBe("before");
});

test("every development incident has a separate partial fix and no held-out task has one", () => {
  const drafts = partials();
  expect([...drafts.keys()].sort()).toEqual(
    cases
      .filter((t) => t.set === "tune")
      .map((t) => t.name)
      .sort(),
  );
  for (const patch of drafts.values()) {
    expect(Object.keys(patch).length).toBeGreaterThan(0);
    for (const [path, edits] of Object.entries(patch)) {
      expect(path).toMatch(/^[\w-]+(\/[\w-]+)+\.py$/);
      expect(edits.length).toBeGreaterThan(0);
      for (const edit of edits) expect(edit.replace).not.toBe(edit.with);
    }
  }
});
