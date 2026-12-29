import { expect, test } from "bun:test";
import { isContractPath, parseContract } from "@tenet/cli/contracts";
import { diagnose } from "../src/workflows/diagnose.ts";
import { comparisons } from "../src/workflows/prompts.ts";
import { replay } from "../src/workflows/replay.ts";
import { median } from "../src/report.ts";
import { assignment, workflow } from "../src/workflows/run.ts";
import { findWorkflow, fresh, large, sessionWorkflows } from "../src/workflows/sets.ts";
import { exercise, failures, patch, type Edit } from "../src/workflows/project.ts";

test("a workflow name identifies one task across all sets", () => {
  const names = sessionWorkflows.map(({ task }) => task.name);
  expect(new Set(names).size).toBe(names.length);
});

test("the CLI can read every workflow contract", () => {
  for (const project of new Set(sessionWorkflows.map((work) => work.project))) {
    for (const [path, text] of Object.entries(project.files)) {
      if (isContractPath(path)) expect(parseContract(path, text), path).toMatchObject({ path });
    }
  }
});

test("prompt comparisons preserve the original studio rule and vary the cache policy only for the exception", () => {
  for (const name of ["suspended-members", "review-window"]) {
    for (const { base, variant } of comparisons(name)) {
      expect(base[".contracts/team.md"]).toContain("Each departure or rejoin");
      expect(base["README.md"]!.includes("personal snapshot")).toBe(
        name === "review-window" && variant === "exception",
      );
    }
  }
  expect(comparisons("venue-waitlist").length).toBeGreaterThan(0);
});

for (const project of [...fresh, ...large]) {
  test(`${project.name} has a working base and both clean and faulty drafts`, async () => {
    expect(await failures(project.files, [...project.examples, ...project.preserve])).toEqual([]);
    expect(project.tasks.some((task) => task.fix.length === 0)).toBe(true);
    expect(project.tasks.some((task) => task.fix.length > 0)).toBe(true);
  });
  for (const task of project.tasks) {
    test(`${task.name} cannot be solved by reverting the draft`, async () => {
      expect((await failures(project.files, task.verify)).length).toBeGreaterThan(0);
    });
  }
}

for (const work of sessionWorkflows) {
  const { task } = work;
  test(`${task.name} starts green in public and the next request needs new work`, async () => {
    const { base, draft, examples, verify, preserve } = assignment(work);
    expect(draft).not.toEqual(base);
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
    for (const checks of [verify, preserve, task.next.verify]) {
      expect((await failures(stripped, checks)).length).toBeGreaterThan(0);
    }
  });
}

test("a fresh author inherits only the files from its own arm, even after an unsuccessful edit", async () => {
  const work = findWorkflow("provider-replay");
  const { task } = work;
  const marker = "// first author";
  const [path, draft, fix] = task.fix[0]!;
  const wrong = 'if (status === "duplicate") return "bad";';
  const edit: Edit = [path, draft, marker + "\n  " + wrong];
  const answer = (edits: Edit[], probe = "") => ({
    cost: 0.01,
    answer: { edits: edits.map(([path, replace, text]) => ({ path, replace, with: text })), probe },
  });
  const inherited: boolean[] = [];
  const result = await workflow(
    work,
    async (snapshot) => {
      expect(snapshot.read(path)).toContain("duplicate");
      return { feedback: "persist the id", seconds: 1, cost: 0.01, unfinished: [] };
    },
    true,
    async (input) => {
      const { request, review, files, last } = input;
      expect(JSON.stringify(input)).not.toContain(task.verify[0]!.name);
      if (request === task.next.request) {
        expect(review).toBeUndefined();
        expect(JSON.stringify(input)).not.toContain("persist the id");
        if (last) return { cost: 0.01, answer: { finish: true } };
        expect(input.before).toEqual({});
        inherited.push(files[path]!.includes(marker));
        return answer(task.next.fix);
      }
      expect(JSON.stringify(input)).not.toContain(task.next.request);
      if (!review) {
        expect(files[path]).not.toContain(marker);
        return { cost: 0.01, answer: { finish: true } };
      }
      if (!last) return answer([edit, [path, "not there", ""]]);
      if (last.error && !last.applied.length) {
        expect(files[path]).not.toContain(marker);
        return answer([edit], 'throw Error("probe failed")');
      }
      if (input.failed.length) {
        expect(last.applied).toEqual([path]);
        expect(last.error).toContain("probe failed");
        expect(last.probe?.ok).toBe(false);
        expect(last.probe?.output).toContain("probe failed");
        expect(files[path]).toContain(marker);
        return answer([[path, wrong, fix]], task.example.run);
      }
      expect(last.probe?.output).toBe(JSON.stringify(task.example.expected));
      return { cost: 0.01, answer: { finish: true } };
    },
  );
  expect(inherited).toEqual([true, false]);
  expect(result.assisted.first.cost).toBeCloseTo(0.05);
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
  result.input.draft[path] += "// changed";
  await expect(replay(result)).rejects.toThrow();
});

test("diagnostic hints stay in their own review and authors start from the same draft", async () => {
  const work = findWorkflow("partial-shipment");
  const { draft } = assignment(work);
  const visible = { ...draft };
  delete visible[".contracts/every-contract-can-be-broken.md"];
  const contract = ".contracts/replay.md";
  const manifest = "src/manifest.js";
  const roots = new Set<string>();
  const rules: string[] = [];
  const messages: (string | undefined)[] = [];
  const edit = { path: "src/probe.js", replace: "", with: "export const local=1" };
  await diagnose(
    "partial-shipment",
    async (snapshot) => {
      roots.add(snapshot.root);
      const rule = snapshot.read(contract)!;
      expect(snapshot.readBase(contract)).toBe(rule);
      expect(snapshot.read(edit.path)).toBeUndefined();
      rules.push(rule);
      return {
        feedback: "review " + roots.size,
        reports: { reviewer: [], checker: [], coordinator: [], visible: [] },
        cost: 0,
        seconds: 1,
        unfinished: [],
        trace: undefined,
        resolution: undefined,
      };
    },
    async ({ files, last, review }) => {
      if (last) {
        expect(review).toBeUndefined();
        expect(last.script).toBe("return 42");
        expect(last.probe).toEqual({ ok: true, output: "42" });
      } else {
        expect(files).toEqual(visible);
        messages.push(review);
        if (!review) return { cost: 0, answer: { edits: [edit], probe: "return 42" } };
      }
      return { cost: 0, answer: { finish: true } };
    },
  );
  expect(roots.size).toBe(6);
  const original = draft[contract]!;
  const location = rules[2]!;
  expect(location).toContain(manifest);
  expect(location).not.toContain(draft[manifest]!);
  expect(rules.slice(0, 4)).toEqual([original, original, location, location]);
  expect(rules[4]).toContain(draft[manifest]);
  expect(rules[5]).toContain(patch(draft, work.task.fix)[manifest]);
  expect(messages).toHaveLength(5);
  expect(messages.slice(0, 2)).toEqual([undefined, "review 1"]);
  expect(messages[2]).toContain("review 1\n");
  expect(messages[3]).toBe("src/manifest.js, src/commands.js");
  expect(messages[4]).toContain("Ship two of five units");
}, 30_000);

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
  const job = assignment(findWorkflow("quiet-digests"));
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
  const work = findWorkflow("interactive-invite");
  const pair = await workflow(
    work,
    async () => ({ feedback: "", cost: 0.2, seconds: 1, unfinished: [] }),
    false,
    async () => ({ cost: 0.01, answer: { edits: [], probe: "return 1" } }),
  );
  expect(pair.alone.first.steps).toHaveLength(4);
  expect(pair.assisted.first.steps).toHaveLength(0);
  expect(pair.alone.first.passed).toBe(false);
  expect(pair.assisted.first.passed).toBe(false);
  expect(pair.assisted.next.steps).toHaveLength(4);
  expect(pair.alone.first.stop).toBe("turns");
  expect(pair.assisted.first.stop).toBe("cost");
});
test("both reports give the middle observations equal weight", () => {
  expect(median([10, 2])).toBe(6);
  expect(median([10, 1, 2])).toBe(2);
});

test("a reservation can record posting order without changing its promise", async () => {
  const work = findWorkflow("cycle-count");
  const { draft, preserve } = assignment(work);
  const alternate = patch(draft, [
    ...work.task.fix,
    ...work.task.next.fix,
    ["src/state.js", "{sku:e.sku,qty:e.qty}", "{sku:e.sku,qty:e.qty,seq:db.log.length}"],
  ]);
  expect(await failures(alternate, [...preserve, ...work.task.next.verify])).toEqual([]);
});
