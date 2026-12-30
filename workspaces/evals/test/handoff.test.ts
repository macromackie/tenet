import { expect, test } from "bun:test";
import { author } from "../src/incidents/author.ts";
import { selectIncidents } from "../src/incidents/cases.ts";
import { assignment, contractsFor, inputs } from "../src/incidents/experiment.ts";
import { modelRequest } from "../src/model.ts";
import { sessionOptions, tenetSkill } from "../src/turn.ts";
import { frozenDrafts } from "../src/incidents/sessions.ts";

const task = selectIncidents("tune", [], false)[0]!;
const { name, repo, before, request, example } = task;
const path = "pkg/main.py";
const base = { [path]: "count = 1" };
const source = { request, example, base, files: base };
const deadline = () => performance.now() + 10_000;

test("the Python author gets a short list of relevant rules and can open a full example", async () => {
  const session = {
    async review() {
      return { cost: 0, clear: true, feedback: "Pass" };
    },
  };
  const rule = ".contracts/callers.md";
  const project = ".contracts/package.md";
  const contracts = {
    ...contractsFor(task, "session"),
    [project]: "---\napplies: pkg/**\n---\n# Use UTC\n\n## Bad\n\nRead the local clock.",
  };
  const result = await author({ ...source, session, contracts }, deadline(), 0, {
    async submit(input) {
      const { skill } = sessionOptions(input);
      const { chars, rules } = modelRequest({ task: request, skill, actions: "" }, input, {});
      expect(skill).toContain("tenet rules");
      expect(rules).not.toContain(".contracts/every-contract-can-be-broken.md");
      expect(rules).toContain(rule);
      expect(rules).toContain(project);
      if (!input.last) {
        expect(input.contracts?.[project]).toBe("Use UTC");
        expect(chars.contracts + chars.skill).toBeLessThan(1500);
        return { cost: 0, answer: { read: [rule, project] } };
      }
      expect(input.excerpts).toEqual([]);
      if (input.last.searched === undefined) {
        expect(input.contracts?.[rule]).toContain("## Good");
        expect(input.contracts?.[project]).toContain("Read the local clock.");
        return { cost: 0, answer: { search: ["count"] } };
      }
      expect(input.contracts?.[rule]).not.toContain("## Good");
      expect(input.contracts?.[project]).toBe("Use UTC");
      return { cost: 0, answer: { escalate: "Stop" } };
    },
    async execute() {
      return { ok: true, output: "" };
    },
  });
  expect(result.steps).toHaveLength(3);
});

test.each(["fresh", "inherited"])("test the %s diff during review", async (kind) => {
  for (const assisted of [false, true]) {
    const reviewState = assisted ? "pending" : "alone";
    expect(sessionOptions({ reviewState, turnsLeft: 3 }).actions.next).toBeDefined();
    expect(sessionOptions({ reviewState, turnsLeft: 2 }).actions.next).toBeUndefined();
    const tested = Promise.withResolvers<void>();
    async function review() {
      await tested.promise;
      return { cost: 0.01, clear: true, feedback: "Pass" };
    }
    const session = assisted ? { review } : {};
    const files = kind === "fresh" ? base : { [path]: "count = 2" };
    const result = await author({ ...source, files, session }, deadline(), 0, {
      async submit(input) {
        if (!input.last) {
          const edits = kind === "fresh" ? [{ path, replace: "1", with: "2" }] : [];
          return { cost: 0, answer: { edits, next: "test", verify: assisted } };
        }
        if (input.independent) {
          expect(input.review).toBeUndefined();
          expect(input.reviewState).toBeUndefined();
          expect(input.exampleResult.output).toBe("count = 2");
          return { cost: 0, answer: { probe: "assert count == 2" } };
        }
        expect(input.last.probe?.ok).toBe(true);
        expect(input.review).toBe(assisted ? "Pass" : undefined);
        return { cost: 0, answer: { finish: true } };
      },
      async execute(files, script) {
        if (script === "assert count == 2") tested.resolve();
        return { ok: true, output: files[path]! };
      },
    });
    expect(result.done).toBe(true);
    expect(result.steps).toHaveLength(3);
    expect(result.cost).toBe(assisted ? 0.01 : 0);
    expect(result.steps[1]?.probeSeconds).toBeGreaterThanOrEqual(0);
    if (assisted) expect(result.steps[1]?.reviewWaitSeconds).toBeGreaterThanOrEqual(0);
  }
});

function firstEdit(next: "edit" | "test" | "finish") {
  return author({ ...source, firstEdit: true }, deadline(), 0, {
    async submit(input) {
      const { last } = input;
      expect(input.contracts).toBeUndefined();
      expect(sessionOptions(input).skill).toBe("");
      if (!last) return { cost: 0, answer: { read: [path] } };
      const replace = last.error ? "1" : "missing";
      const edits = [{ path, replace, with: "2" }];
      const probe = next === "test" ? "" : "print(count)";
      return { cost: 0, answer: { next, edits, search: ["count"], probe } };
    },
    async execute(files) {
      return { ok: true, output: files[path]! };
    },
  });
}

test("both authors inherit the first edit and run the planned test alongside any review", async () => {
  const { files, ...capture } = await firstEdit("test");
  expect(capture.steps).toHaveLength(3);
  const draft = {
    name,
    repo,
    before,
    request,
    changes: files,
    capture,
    inputs: inputs(task, { changes: files, capture }),
  };
  const [saved] = frozenDrafts(JSON.parse(JSON.stringify([draft])), undefined, []);
  for (const assisted of [false, true]) {
    const testing = Promise.withResolvers<void>();
    const reviewing = Promise.withResolvers<void>();
    async function review() {
      reviewing.resolve();
      await testing.promise;
      return { clear: true, cost: 0, feedback: "review text" };
    }
    const session = assisted ? { review } : {};
    const job = { ...assignment(task, session), base, files, resume: saved!.capture };
    const result = await author(job, deadline(), 0, {
      async submit(input) {
        expect(Object.hasOwn(input, "contracts")).toBe(assisted && !input.independent);
        if (!input.independent) {
          if (assisted) expect(sessionOptions(input).skill).toContain(tenetSkill);
          else expect(sessionOptions(input).skill).toBe("");
          expect(input.last?.probe?.output).toBe("count = 2");
          expect(input.review).toBe(assisted ? "review text" : undefined);
          return { cost: 0, answer: { finish: true } };
        }
        expect(input.matches).toContain(`${path}:1 count = 2`);
        expect(input.excerpts[0]?.text).toBe("count = 2");
        expect(input.last?.next).toBe("test");
        expect(input.exampleResult.output).toBe("count = 2");
        expect(input.review).toBeUndefined();
        return { cost: 0, answer: { probe: "assert count == 2" } };
      },
      async execute(current, script) {
        expect(script).toBe("assert count == 2");
        testing.resolve();
        if (assisted) await reviewing.promise;
        return { ok: true, output: current[path]! };
      },
    });
    expect(result.done).toBe(true);
  }
  expect(() => frozenDrafts([{ ...draft, changes: base }], undefined, [])).toThrow();
});

test("a ready batch with its test already supplied waits for review and still needs a decision", async () => {
  const { files, ...resume } = await firstEdit("finish");
  const session = {
    async review(draft: typeof files) {
      expect(draft).toEqual(files);
      return { cost: 0.01, feedback: "Pass", clear: true };
    },
  };
  const result = await author({ ...source, files, resume, session }, deadline(), 0, {
    async submit(input) {
      expect(input.review).toBe("Pass");
      expect(input.last?.probe?.output).toBe("count = 2");
      return { cost: 0, answer: { escalate: "Need a decision" } };
    },
    async execute() {
      throw new Error("The supplied test already ran.");
    },
  });
  expect(result.stop).toBe("owner");
  expect(result.cost).toBe(0.01);
  expect(result.openingWaitSeconds).toBeGreaterThanOrEqual(0);
});

test("an empty capture keeps the earlier test result through later reads", async () => {
  const { files, ...capture } = await author({ ...source, firstEdit: true }, deadline(), 0, {
    async submit() {
      return { cost: 1, answer: { probe: "print(count)" } };
    },
    async execute() {
      return { ok: true, output: "1" };
    },
  });
  expect(files).toEqual(base);
  const inputsId = inputs(task, { changes: {}, capture });
  const [saved] = frozenDrafts(
    [{ name, repo, before, request, changes: {}, capture, inputs: inputsId }],
    undefined,
    [],
  );
  expect(saved!.capture?.stop).toBe("cost");
  await author({ ...source, session: {}, resume: saved!.capture }, deadline(), 0, {
    async submit({ last, excerpts }) {
      expect(last?.probe?.output).toBe("1");
      return { cost: excerpts.length ? 1 : 0, answer: { read: [path] } };
    },
    async execute() {
      return { ok: true, output: "" };
    },
  });
});

test("the author can use a captured test immediately but still needs a pass on the submitted files", async () => {
  const { files, ...resume } = await firstEdit("edit");
  for (const assisted of [false, true]) {
    let reviews = 0;
    async function review() {
      reviews++;
      return { cost: 0, feedback: "OK", clear: true };
    }
    const session = assisted ? { review } : {};
    const result = await author({ ...source, files, resume, session }, deadline(), 0, {
      async submit(input) {
        expect(input.independent).toBeFalsy();
        if (input.last?.applied.length) expect(input.last.next).toBe("edit");
        expect(input.last?.probe?.output).toBe("count = 2");
        return { cost: 0, answer: input.last?.error ? { verify: true } : { finish: true } };
      },
      async execute() {
        return { ok: true, output: "2" };
      },
    });
    expect(result.done).toBe(true);
    expect(result.steps).toHaveLength(assisted ? 3 : 1);
    expect(reviews).toBe(assisted ? 1 : 0);
  }
});
