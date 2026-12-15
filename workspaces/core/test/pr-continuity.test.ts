import { Effect } from "effect";
import { expect, test } from "bun:test";
import { exitCode, render, type Exit } from "../src/cli/index.ts";
import type { Defect, Inventory, Obligation } from "../src/contracts/index.ts";
import { seal, type End, type ObligationAssessment, type Sealed } from "../src/evidence/index.ts";
import { fingerprint } from "../src/kernel/index.ts";

const identity = {
  cell: "head/head",
  clause: "api#exports",
  subject: "a,b.ts",
  scope: "file",
} as const;
const item: Obligation = {
  ...identity,
  id: fingerprint(identity),
  requirement: fingerprint("Keep helpers private"),
  binding: { kind: "embedded", rule: "exports" },
  target: identity.subject,
};
const inventory: Inventory = {
  basePolicy: fingerprint("base policy"),
  policy: fingerprint("policy"),
  baseSnapshot: fingerprint("base"),
  snapshot: fingerprint("head"),
  scope: "all",
  mode: "mechanical",
  items: [item],
  emptyReason: null,
};
const failure: Defect = {
  path: item.subject,
  line: 2,
  column: 4,
  severity: "error",
  code: "export",
  anchor: "helper",
  message: "50%\r\n::warning::",
  observed: "Exported helper",
  expected: "Private helper",
  consequence: "Callers depend on it",
  guidance: "Remove the export",
};
const reason = "Partial scan\n::error::";

function assessment(failures: Defect[], gap: string | null = null): ObligationAssessment {
  const value = { id: item.id, failures, gap, support: { subject: item.subject } };
  const key = { name: "exports", version: 1, input: item.id };
  return {
    id: item.id,
    outcome: failures.length ? "violated" : "holds",
    proof: {
      obligation: item,
      verifier: "embedded:exports",
      trace: { value, root: { key, hash: fingerprint(value) }, deps: [], reused: false },
    },
  };
}

function compareFinding(run: Sealed, log: unknown, github: string, text: string) {
  const [finding] = run.report.findings;
  if (!finding) {
    expect(log).toMatchObject({ runs: [{ results: [] }] });
    expect(github).not.toContain("tenet ask");
    return;
  }
  const { clause, ask, fingerprint, evidence, guidance, message } = finding;
  const command = "tenet ask " + ask;
  expect(text).toContain(ask);
  expect(text).not.toMatch(/b3:[0-9a-f]{64}/u);
  expect(github).toContain("::error file=a%2Cb.ts,line=2,col=4,title=" + clause);
  expect(github).toContain(fingerprint.replace(":", "%3A"));
  expect(github).toContain("50%25%0D%0A::warning::");
  expect(github).toContain(command);
  const result = {
    ruleId: clause,
    partialFingerprints: { "tenet/v1": fingerprint },
    properties: { ask, evidence, guidance },
    message: { text: `${message} · ${command}` },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: "a%2Cb.ts" },
          region: { startLine: 2, startColumn: 4 },
        },
      },
    ],
  };
  expect(log).toMatchObject({ runs: [{ results: [result] }] });
}

function compareCompletion(run: Sealed, code: Exit, log: unknown, github: string, text: string) {
  const { complete, coverage } = run.report;
  const { end } = run.manifest;
  const detail = end === "finished" ? "Partial scan" : end;
  const invocation = {
    executionSuccessful: complete,
    exitCode: code,
    toolExecutionNotifications: complete
      ? []
      : expect.arrayContaining([
          expect.objectContaining({
            level: expect.stringMatching(/^(warning|error)$/u),
            message: { text: expect.stringMatching(new RegExp(`R42.*${detail}`)) },
          }),
        ]),
  };
  expect(log).toMatchObject({
    version: "2.1.0",
    runs: [{ properties: { complete, coverage }, invocations: [invocation] }],
  });
  const prefix = "::warning title=tenet incomplete verification::R42";
  expect(github.includes(prefix)).toBe(!complete);
  expect(text.includes("incomplete verification")).toBe(!complete);
  if (complete) return;
  expect(github).toContain(detail);
  expect(text).toContain(detail);
  expect(github).not.toContain("\n::error::");
  expect(github).toContain(coverage.unverified + " unverified");
}

const other = { ...identity, subject: "other.ts" };
const second: Obligation = { ...item, ...other, id: fingerprint(other), target: other.subject };
const violation = assessment([failure]);
const gap: ObligationAssessment = { id: item.id, outcome: "unverified", reason };
const cases: [string, ObligationAssessment[], End, Exit, boolean][] = [
  ["clean", [assessment([])], "finished", 0, true],
  ["violation", [violation], "finished", 1, true],
  ["partial violation", [assessment([failure], reason)], "finished", 1, false],
  ["violation and gap", [violation, { ...gap, id: second.id }], "finished", 1, false],
  ["gap only", [gap], "finished", 2, false],
  ["failure", [assessment([])], "failed", 3, false],
  ["cancellation", [assessment([])], "cancelled", 130, false],
  ["failed after finding", [violation], "failed", 3, false],
  ["cancelled after finding", [violation], "cancelled", 130, false],
];
for (const [name, results, end, code, complete] of cases) {
  test(`all formats preserve ${name} (exit ${code})`, () => {
    const items = results.length === 2 ? [item, second] : [item];
    const run = Effect.runSync(seal("R42", { ...inventory, items }, results, { total_ms: 1 }, end));
    const { bytes, report } = run;
    expect(exitCode(run)).toBe(code);
    expect(report.complete).toBe(complete);
    const log: unknown = JSON.parse(render(run, "sarif"));
    const github = render(run, "github");
    const text = render(run, "text");
    compareFinding(run, log, github, text);
    compareCompletion(run, code, log, github, text);
    expect(render(run, "json")).toBe(bytes + "\n");
    expect(JSON.parse(render(run, "jsonl"))).toEqual({
      schema: "tenet.event/2",
      run: "R42",
      type: "result",
      report: JSON.parse(bytes),
    });
    expect(JSON.stringify(run.report)).toBe(bytes);
  });
}
