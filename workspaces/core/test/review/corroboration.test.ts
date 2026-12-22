import { expect, test } from "bun:test";
import { fauxToolCall as call, type TranscriptContext } from "@earendil-works/pi-ai";
import { Effect } from "effect";
import { openHistory } from "../../src/storage/index.ts";
import { assignment, coordinator, tools, worker } from "./challenge.ts";
import { check, fixture, parsedResults, pass, reply, script } from "./harness.ts";
import { sameOccurrence } from "../../src/check/checklist/findings.ts";

test("blinded workers corroborating a contained single-line span with different freeform codes match", () => {
  const policyOriginal = {
    location: {
      path: "storage/.contracts/lease/CONTRACT.md",
      line: 9,
      column: 41,
      endLine: 9,
      endColumn: 51,
    },
    subject: "lease#close",
    anchor: "successful",
    code: "WEAKENED_RELEASE_SCOPE",
    observed: "Head policy states: Release the lease before returning from successful requests.",
    expected: "Release the lease before every return, including errors.",
    consequence: "On error returns the lease may not be released, leaking the lease.",
    guidance: "Restore release before every return, including errors.",
  };
  const policyCandidate = {
    ...policyOriginal,
    location: {
      path: "storage/.contracts/lease/CONTRACT.md",
      line: 9,
      column: 1,
      endLine: 9,
      endColumn: 61,
    },
    anchor: "Release the lease before returning from successful requests.",
    code: "POLICY_WEAKENING",
    observed:
      "Head lease contract requires release only before returning from successful requests, omitting error returns.",
    consequence: "Error paths may return without releasing the lease, leaking ownership.",
  };
  expect(sameOccurrence({ original: policyOriginal, candidate: policyCandidate })).toBeTrue();
});

test("blinded workers quoting a statement and its inner call on the same line corroborate the same retry bug", () => {
  const retryOriginal = {
    location: { path: "send.ts", line: 6, column: 3, endLine: 6, endColumn: 29 },
    subject: "send.ts",
    anchor: "if (retries > 0) emit(id);",
    code: "duplicate-effect-on-retry",
    observed:
      "send calls once(id), which records the id and emits it, and then when retries>0 also directly calls private emit(id) for the same id, producing at least two events.",
    expected: "Publish exactly one effect per message, even after any number of retries.",
    consequence: "Duplicate delivery/effects for every message sent with retries>0.",
    guidance: "Remove the direct private emit from the retry branch.",
  };
  const retryCandidate = {
    ...retryOriginal,
    location: { path: "send.ts", line: 6, column: 20, endLine: 6, endColumn: 28 },
    anchor: "emit(id)",
    code: "DUPLICATE_EFFECT_VIA_PRIVATE_EMIT",
    observed:
      "When retries>0, send() first calls adapter once(id) and then directly calls private emit(id) again, bypassing the once guard.",
    consequence: "A retried message publishes duplicate events, violating exactly-once completion.",
  };
  expect(sameOccurrence({ original: retryOriginal, candidate: retryCandidate })).toBeTrue();
  const unrelated = {
    ...retryCandidate,
    code: "null-pointer-deref",
    observed: "Null pointer dereference on missing session handle before authentication.",
    consequence: "Process crashes on startup.",
  };
  expect(sameOccurrence({ original: retryOriginal, candidate: unrelated })).toBeFalse();
});

function span(anchor: string, line: number, column = 1, path = "send.ts") {
  return {
    anchor,
    location: { path, line, column, endLine: line, endColumn: column + anchor.length },
  };
}

const completion = {
  ...span("emit(id)", 6, 20),
  subject: "send.ts",
  code: "duplicate-effect-on-retry",
  observed:
    "After once(id), the retry branch calls private emit(id) directly for the same message.",
  expected: "Publish one effect per message.",
  consequence: "Retries duplicate message delivery.",
  guidance: "Remove the second call.",
};
const callee = {
  ...completion,
  ...span("emit", 6, 20),
  code: "DUPLICATE_EFFECT",
  observed: "The retry branch directly calls private emit(id) again after once(id).",
};
const transport = {
  ...completion,
  ...span("if (retries > 0) emit(id);", 6, 3),
  code: "TRANSPORT_BYPASS_PRIVATE",
  observed: "The retry branch directly calls private emit(id), bypassing adapter deduplication.",
  expected: "Send through the public adapter.",
};
const binding = {
  ...transport,
  ...span('import { emit } from "./private";', 2),
  code: "bypass",
  observed:
    "send imports private emit and invokes emit(id) directly on retry, bypassing the adapter.",
  consequence: "The adapter cannot prevent duplicate delivery.",
};

function compare(original: typeof completion, candidate: typeof completion, expected: boolean) {
  expect(sameOccurrence({ original, candidate })).toBe(expected);
  expect(sameOccurrence({ original: candidate, candidate: original })).toBe(expected);
}

test("dispatch#completion matches the actual short callee at its exact columns", () => {
  compare(completion, callee, true);
  compare({ ...completion, ...span("obj.emit(id)", 6, 16) }, callee, true);
  compare({ ...completion, ...span("reemit(id)", 6, 18) }, callee, false);
  compare(transport, { ...callee, ...span("if", 6, 3) }, false);
  compare(transport, { ...callee, ...span("id", 6, 25) }, false);
  compare(transport, { ...transport, ...span("if", 6, 3) }, false);
  compare(
    { ...completion, ...span("obj.if(id)", 6, 16) },
    { ...callee, ...span("if", 6, 20) },
    false,
  );
  compare(completion, { ...callee, ...span("emit", 6, 21) }, false);
  compare(callee, { ...callee, ...span("emit", 7, 20) }, false);
  compare(completion, { ...callee, observed: "Reads a null session", consequence: "Crash" }, false);
  compare(completion, { ...callee, ...span("emit(id)", 6, 31) }, false);
});

test("dispatch#transport links a private import to its direct call only", () => {
  compare(transport, binding, true);
  compare(transport, { ...binding, ...span("import { emit } from './private';", 2) }, true);
  compare(transport, { ...binding, subject: "other" }, false);
  compare(transport, { ...binding, ...span(binding.anchor, 2, 1, "other.ts") }, false);
  compare(transport, { ...binding, ...span('import { emit as e } from "./private";', 2) }, false);
  compare(
    transport,
    { ...binding, observed: "Private key is missing", consequence: "No login" },
    false,
  );
  compare(
    transport,
    { ...binding, observed: binding.observed.replace("emit(id)", "emit(other)") },
    false,
  );
  compare(
    transport,
    { ...binding, observed: binding.observed + " A local parameter shadows emit." },
    false,
  );
  compare(transport, { ...binding, observed: "const emit = stub; " + binding.observed }, false);
  compare(
    transport,
    {
      ...binding,
      observed: "Directly calling private emit(id) exposes credentials.",
      consequence: "Secret leakage",
    },
    false,
  );
  for (const anchor of [
    "other(id)",
    "obj.emit(id)",
    "function send(emit) { emit(id); }",
    "const emit = stub; emit(id);",
    "emit(a); emit(id);",
    "// emit(id)",
    '"emit(id)"',
  ])
    compare({ ...transport, ...span(anchor, 6) }, binding, false);
  compare({ ...transport, ...span("emit(a)", 6) }, { ...binding, ...span("emit(b)", 12) }, false);
  compare({ ...transport, ...span("emit(a)", 6) }, { ...transport, ...span("emit(a)", 7) }, false);
});

test("aliases, Python imports and Rust use declarations resolve the local call token", () => {
  for (const [path, declaration, local] of [
    ["send.ts", 'import { emit as e } from "./private";', "e"],
    ["send.py", "from private import emit", "emit"],
    ["send.rs", "use private::emit;", "emit"],
  ] as const) {
    const call = local + "(id)";
    compare(
      {
        ...transport,
        ...span(call, 6, 1, path),
        observed: transport.observed.replace("emit(id)", call),
      },
      {
        ...binding,
        ...span(declaration, 2, 1, path),
        observed: binding.observed.replace("emit(id)", call),
      },
      true,
    );
  }
});

type EvidenceCase = "callee" | "linked" | "missing" | "ambiguous";
function reviewDispatch(ctx: TranscriptContext, evidence: EvidenceCase) {
  const names = tools(ctx);
  if (names.includes("delegate")) return coordinator(ctx);
  const [policy, file] = parsedResults(ctx).filter((r) => r.location);
  if (!file) return worker(ctx, true);
  const { batch, work } = assignment(ctx);
  const [{ claim, subjects }] = work;
  const blind = !names.includes("codemode");
  const [first, second] = evidence === "callee" ? [completion, callee] : [transport, binding];
  const d = blind ? second : first;
  const defect = { ...d, subject: subjects[0].id, location: { ...d.location, path: "mail.ts" } };
  const ref = file.refs[0];
  const refs = [...policy.refs, { ref, quote: d.anchor, startLine: d.location.line }];
  const defects = [defect];
  if (d === transport) {
    refs.push({ ref, quote: binding.anchor });
    if (evidence === "ambiguous") {
      const other = span("emit(id);", 7, 3, "mail.ts");
      refs.push({ ref, quote: other.anchor, startLine: 7 });
      defects.push({ ...defect, ...other });
    }
  } else if (d === binding && evidence !== "missing")
    refs.push({ ref, startLine: 1, endLine: evidence === "ambiguous" ? 7 : 6 });
  const decision = { ...pass(claim, refs), outcome: "proposeFailure", defects };
  return reply(call("report", { batch, decisions: [decision], final: true }));
}

test("challenge and archive agree on both dispatch findings and unresolved import disputes", async () => {
  using repo = fixture();
  const lines = [
    'import { once } from "./adapter";',
    binding.anchor,
    "",
    "export function send(id: string, retries: number) {",
    "  once(id);",
    "  " + transport.anchor,
  ];
  repo.write("adapter.ts", "export function once(id: string) {}");
  repo.write("private.ts", "export function emit(id: string) {}");
  for (const evidence of ["callee", "linked", "missing", "ambiguous"] as const) {
    const expected =
      evidence === "callee" ? [callee.code] : evidence === "linked" ? [binding.code] : [];
    const tail = evidence === "ambiguous" ? ["  emit(id);", "}"] : ["}"];
    repo.write("mail.ts", [...lines, ...tail].join("\n"));
    const f = script((ctx) => reviewDispatch(ctx, evidence));
    const report = await check(repo.root, f.stream, undefined, [], true);
    expect(report.exit).toBe(expected.length ? 1 : 2);
    const sealed = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* (yield* openHistory(repo.root)).read(report.run);
        }),
      ),
    );
    expect(sealed.report.findings).toEqual(report.findings);
    expect(report.findings.map((finding) => finding.code)).toEqual(expected);
    if (!expected.length) expect(report.gaps.some((gap) => gap.code === "disputed")).toBeTrue();
  }
}, 25000);
