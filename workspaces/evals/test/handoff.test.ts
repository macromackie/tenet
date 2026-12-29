import { expect, test } from "bun:test";
import { author } from "../src/incidents/author.ts";
import { selectIncidents } from "../src/incidents/cases.ts";
import { contractsFor, inputs } from "../src/incidents/experiment.ts";
import { frozenDrafts } from "../src/incidents/sessions.ts";

const task = selectIncidents("tune", [], false)[0]!;
const { name, repo, before, request, example } = task;
const path = "pkg/main.py";
const base = { [path]: "count = 1" };
const source = { request, example, base, files: base, contracts: contractsFor(task, "session") };
const empty = { edits: [], read: [], search: [], probe: "" };
const deadline = () => performance.now() + 10_000;

function firstEdit(next?: "edit" | "finish") {
  return author({ ...source, firstEdit: true }, deadline(), 0, {
    async submit({ last }) {
      if (!last) return { cost: 0, answer: { ...empty, read: [path] } };
      const replace = last.error ? "1" : "missing";
      const edits = [{ path, replace, with: "2" }];
      return {
        cost: 0,
        answer: { ...empty, ...(next && { next }), edits, search: ["count"], probe: "print(count)" },
      };
    },
    async execute(files) {
      return { ok: true, output: files[path]! };
    },
  });
}

test("all continuations inherit the first applied edit and the author's view before seeing review", async () => {
  const { files, ...capture } = await firstEdit();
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
  for (const session of [{}, { review: async () => ({ clear: true, cost: 0, feedback: "review text" }) }]) {
    const result = await author({ ...source, files, session, resume: saved!.capture }, deadline(), 0, {
      async submit(input) {
        if (!input.independent) return { cost: 0, answer: empty };
        expect(input.matches).toContain(`${path}:1 count = 2`);
        expect(input.excerpts[0]?.text).toBe("count = 2");
        expect(input.last?.probe?.output).toBe("count = 2");
        expect(input.exampleResult.output).toBe("count = 2");
        expect(input.review).toBeUndefined();
        return { cost: 0, answer: { ...empty, probe: "assert count == 2" } };
      },
      async execute() {
        return { ok: true, output: "" };
      },
    });
    expect(result.done).toBe(true);
  }
  expect(() => frozenDrafts([{ ...draft, changes: base }], undefined, [])).toThrow();
});

test("a ready batch with its test already supplied waits for review and still needs a decision", async () => {
  const { files, ...resume } = await firstEdit("finish");
  const session = {
    authorLed: true,
    async review(draft: typeof files) {
      expect(draft).toEqual(files);
      return { cost: 0.01, feedback: "Pass", clear: true };
    },
  };
  const result = await author({ ...source, files, resume, session }, deadline(), 0, {
    async submit(input) {
      expect(input.review).toBe("Pass");
      expect(input.last?.probe?.output).toBe("count = 2");
      return { cost: 0, answer: { ...empty, escalate: "Need a decision" } };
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
      return { cost: 1, answer: { ...empty, probe: "print(count)" } };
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
      return { cost: excerpts.length ? 1 : 0, answer: { ...empty, read: [path] } };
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
    const session = { authorLed: true, ...(assisted && { review }) };
    const result = await author({ ...source, files, resume, session }, deadline(), 0, {
      async submit(input) {
        expect(input.independent).toBeFalsy();
        if (input.last?.applied.length) expect(input.last.next).toBe("edit");
        expect(input.last?.probe?.output).toBe("count = 2");
        return { cost: 0, answer: { ...empty, verify: !!input.last?.error } };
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
