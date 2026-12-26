import { expect, test } from "bun:test";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { obj } from "@earendil-works/pi-schema";
import { readAnswer, requestFailure } from "../src/model.ts";
import { editActions } from "../src/turn.ts";

const parameters = obj(editActions);
const edit = { path: "src/a.js", replace: "private text", with: "replacement" };
const action = { edits: [edit], probe: "" };
const submit = fauxToolCall("submit", action);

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
  expect(requestFailure(Object.assign(new Error(edit.replace), { status: 401 }))).toContain("HTTP 401");
  expect(requestFailure(new Error(edit.replace))).not.toContain(edit.replace);
  expect(readAnswer(fauxAssistantMessage(submit, { stopReason: "aborted" }), parameters).error).toContain(
    "stop=aborted",
  );
});
