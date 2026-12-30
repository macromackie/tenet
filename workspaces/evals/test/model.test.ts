import { expect, test } from "bun:test";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { obj } from "@earendil-works/pi-schema";
import { modelRequest, readAnswer, requestFailure } from "../src/model.ts";
import { authorReport } from "../src/author-report.ts";
import { editActions } from "../src/turn.ts";

const parameters = obj(editActions);
const edit = { path: "src/a.js", replace: "private text", with: "replacement" };
const action = { edits: [edit], probe: "" };
const submit = fauxToolCall("submit", action);

test("request sizes include rules in the prompt, files and excerpts without recording their contents", () => {
  const contracts = { ".contracts/a.md": edit.replace + "\n" };
  const files = { ...contracts, [edit.path]: edit.replace };
  const excerpts = [{ path: "pkg/.contracts/b.md", text: edit.replace }];
  const input = {
    contracts,
    excerpts,
    review: edit.replace,
    paths: [edit.path],
    changes: { [edit.path]: edit.replace },
  };
  const prompt = { task: "Use ", skill: edit.replace, actions: "Choose an edit." };
  const { context, ...sizes } = modelRequest(prompt, input, parameters);
  expect(context.systemPrompt.split(edit.replace)).toHaveLength(2);
  expect(sizes.rules).toEqual([".contracts/a.md", "pkg/.contracts/b.md"]);
  expect(sizes.chars.contracts).toBe(JSON.stringify(contracts).length + JSON.stringify(excerpts).length);
  expect(sizes.chars.total).toBe(
    context.systemPrompt.length + JSON.stringify(input).length + JSON.stringify(context.tools).length,
  );
  expect(sizes.chars.skill).toBe(edit.replace.length);
  expect(JSON.stringify(sizes)).not.toContain(edit.replace);
  const embedded = modelRequest({ ...prompt, skill: "" }, { files }, parameters);
  expect(embedded.chars.skill).toBe(0);
  expect(embedded.context.systemPrompt).not.toContain(edit.replace);
  expect(embedded.chars.contracts).toBe(JSON.stringify(contracts).length);
  const plain = modelRequest("Test the change", { files: { [edit.path]: edit.replace } }, parameters);
  expect(plain.chars.skill).toBe(0);
  expect(plain.chars.contracts).toBe(0);
  expect(plain.rules).toEqual([]);
  const answer = { read: [".contracts/a.md:1", edit.path], search: [edit.replace] };
  const step = { seconds: 1, turn: { metrics: { ...sizes, seconds: 1 }, answer } };
  const rejected = { ...step, editRejected: true, error: `Stale edit: ${edit.replace}`, seconds: 2.5 };
  const another = { seconds: 1, editRejected: true, error: "No matching text." };
  const invalid = { seconds: 3, error: "Use retry alone." };
  const summary = authorReport([{ name: "short-edit", steps: [invalid, step, rejected, another] }]).join(
    "\n",
  );
  expect(summary).toContain("2/4");
  expect(summary).toContain("Turns with rejected edits: 2 (3.5s)");
  expect(summary).toContain("in short-edit, turn 2");
  expect(summary).toContain(
    `Peak file list ${JSON.stringify(input.paths).length} characters in short-edit, turn 2`,
  );
  expect(summary).toContain(`Peak diff ${JSON.stringify(input.changes).length} characters`);
  expect(summary).toContain(".contracts/a.md ×2");
  expect(summary).toContain("Requests to open contracts: 2. Repeats within an attempt: 1.");
  expect(summary).toContain("Most turns reading or searching: 2/4 in short-edit.");
  expect(authorReport([{ steps: [step] }, { steps: [step] }]).join("\n")).toContain(
    "Repeats within an attempt: 0.",
  );
  expect(summary).not.toContain(edit.replace);
});

test("only one complete tool call can supply an edit", () => {
  const complete = fauxAssistantMessage(submit, { stopReason: "toolUse" });
  expect(readAnswer(complete, parameters).answer).toEqual(action);

  const partial = fauxAssistantMessage(submit, { stopReason: "length" });
  partial.usage.cost.total = 0.02;
  partial.usage.output = 4096;
  const truncated = readAnswer(partial, parameters);
  expect(truncated).toMatchObject({ cost: 0.02, stopReason: "length", outputTokens: 4096 });
  expect(JSON.stringify(truncated)).not.toContain(edit.replace);
  expect(truncated.answer).toBeUndefined();
  expect(truncated.error).toContain("length");

  const calls = [submit, fauxToolCall("search", {})];
  const multiple = readAnswer(fauxAssistantMessage(calls, { stopReason: "toolUse" }), parameters);
  expect(multiple.answer).toBeUndefined();
  expect(multiple.error).toMatch(/2.*submit.*search/);
});

test("a rejected call identifies the bad field without repeating the submitted code", () => {
  const call = fauxToolCall("submit", { edits: [{ ...edit, with: {} }], probe: "" });
  const result = readAnswer(fauxAssistantMessage(call, { stopReason: "toolUse" }), parameters);
  expect(result.error).toMatch(/edits.*0.*with.*string/);
  expect(result.error).not.toContain(edit.replace);

  const broken = { ...submit, argumentsError: `Bad JSON near ${edit.replace}` };
  const malformed = readAnswer(fauxAssistantMessage(broken, { stopReason: "toolUse" }), parameters);
  expect(malformed.answer).toBeUndefined();
  expect(malformed.error).not.toContain(edit.replace);
});

test("provider failures explain the cause without repeating private inputs", () => {
  const reply = fauxAssistantMessage(submit, { stopReason: "error" });
  reply.errorMessage = `Rate limit exceeded for ${edit.replace}`;
  const rejected = readAnswer(reply, parameters);
  expect(rejected.answer).toBeUndefined();
  expect(rejected.error).toContain("rate limit");
  expect(rejected.error).not.toContain(edit.replace);
  expect(requestFailure(new Error(`429 ${edit.replace}`))).toBe(requestFailure(reply.errorMessage));
  expect(() => requestFailure(Object.assign(new Error(edit.replace), { status: 401 }))).toThrow("HTTP 401");
  expect(requestFailure(new Error(edit.replace))).not.toContain(edit.replace);
  expect(readAnswer(fauxAssistantMessage(submit, { stopReason: "aborted" }), parameters).error).toContain(
    "stop=aborted",
  );
});

test("an author cannot fix a denied model request by spending another turn", () => {
  const reply = fauxAssistantMessage(submit, { stopReason: "error" });
  reply.errorMessage = `403 API key budget limit exceeded (${edit.replace})`;
  expect(() => readAnswer(reply, parameters)).toThrow(/HTTP 403.*budget/i);
  expect(() => readAnswer(reply, parameters)).not.toThrow(edit.replace);
});
