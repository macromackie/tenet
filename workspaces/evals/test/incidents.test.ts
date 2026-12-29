import { expect, test } from "bun:test";
import { batches, incidents, partials, selectIncidents } from "../src/incidents/cases.ts";
import {
  contractsFor,
  inputs,
  makeDraft,
  restore,
  validate,
  type Pair,
} from "../src/incidents/experiment.ts";
import { frozenDrafts } from "../src/incidents/sessions.ts";

const cases = incidents();

test("each project contributes distinct pinned fixes to each comparison", () => {
  const original = cases.filter((t) => ["tune", "hold", "fresh"].includes(t.set));
  const projects = Map.groupBy(original, (task) => task.repo);
  expect(projects.size).toBe(6);
  for (const tasks of projects.values()) {
    expect(tasks.filter((task) => task.set === "tune")).toHaveLength(2);
    expect(tasks.filter((task) => task.set === "hold")).toHaveLength(6);
    expect(tasks.filter((task) => task.set === "fresh")).toHaveLength(5);
  }
  for (const batch of batches) {
    const selected = selectIncidents(batch, [], false);
    expect(selected).toHaveLength(30);
    const packages = Map.groupBy(selected, (task) => task.repo);
    expect(packages.size).toBe(10);
    for (const tasks of packages.values()) {
      expect(tasks).toHaveLength(3);
      expect(tasks.some((task) => task.next?.length)).toBe(true);
    }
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

test("later changes share the same package rule and keep the request visible", () => {
  const history = selectIncidents("history", [], false);
  for (const tasks of Map.groupBy(history, (task) => task.repo).values()) {
    const contract = tasks[0]!.contract!;
    expect(tasks.length).toBeGreaterThan(1);
    for (const task of tasks) {
      const rules = contractsFor(task, "session");
      expect(rules[".contracts/package.md"]).toBe(contract);
      expect(rules[".contracts/callers.md"]).toContain("[REQUEST.md](../REQUEST.md)");
      expect(Object.keys(rules)).toHaveLength(2);
    }
  }
});

test("eight tuning incidents each have two separate follow-ups", () => {
  const handoffs = cases.filter((task) => task.set === "tune" && task.next?.length);
  expect(handoffs).toHaveLength(8);
  for (const { next } of handoffs) {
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
  const base = {
    "pkg/main.py": "before",
    "pkg/data.txt": "data",
    "pkg/main_test.pyi": "test",
    "tests/helpers.py": "fixture",
  };
  expect(restore(base, { "pkg/main.py": "after" })).toEqual({ ...base, "pkg/main.py": "after" });
  for (const path of [
    "../main.py",
    "pkg/new.py",
    "pkg/data.txt",
    "/tmp/main.py",
    "pkg/main_test.pyi",
    "tests/helpers.py",
  ]) {
    expect(() => restore(base, { [path]: "edit" })).toThrow("Invalid source edit");
  }
  expect(base["pkg/main.py"]).toBe("before");
});

test("frozen drafts cover each selected request once and stay attached to its pinned source", () => {
  const entries = cases.map(({ name, repo, before, request }) => ({
    name,
    repo,
    before,
    request,
    changes: { "pkg/main.py": name },
  }));
  const a = entries[0]!;
  const b = entries[1]!;
  const pair = [a, b];
  expect(frozenDrafts(pair, undefined, []).map(({ task }) => task.name)).toEqual([a.name, b.name]);
  expect(frozenDrafts(entries, "tune", [])).toHaveLength(12);
  expect(frozenDrafts(entries, undefined, [b.name]).map(({ source }) => source)).toEqual([b.changes]);
  expect(() => frozenDrafts([a], undefined, [a.name, b.name])).toThrow();
  expect(() => frozenDrafts([a, b, b], undefined, [])).toThrow();
  for (const field of ["repo", "before", "request"])
    expect(() => frozenDrafts([a, { ...b, [field]: "changed" }], undefined, [])).toThrow();
  for (const changes of [null, [], {}, "text"])
    expect(() => frozenDrafts([a, { ...b, changes }], undefined, [])).toThrow();
});

test("an unchanged file cannot turn an empty start into a repair", async () => {
  const base = { "pkg/main.py": "original" };
  await expect(makeDraft(cases[0]!, base, { ...base })).rejects.toThrow("No changes");
});

test("only development tasks have partial fixes, including one per historical package", () => {
  const drafts = partials();
  const history = selectIncidents("history", [], true);
  expect(history).toHaveLength(6);
  expect(new Set(history.map((task) => task.repo)).size).toBe(history.length);
  expect(() => selectIncidents(undefined, [cases.find((task) => task.set === "hold")!.name], true)).toThrow();
  expect([...drafts.keys()].sort()).toEqual(
    cases
      .filter((t) => t.set === "tune")
      .concat(history)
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
