import { status } from "../../src/cli/status.ts";
import { text } from "../../src/cli/render/text.ts";
import { expect } from "bun:test";
import { config } from "../tools/probe.ts";
import { scenario } from "../fixture.ts";

scenario("path status shows failure rules without repo scans", function* ({ root, write }) {
  yield* write("tenet.toml", config("universal@3", "typescript@2"));
  yield* write("src/deployment-errors.ts", "export function recover() {}");
  const { report } = yield* status(root, "src/deployment-errors.ts", true);
  const output = text(report);
  expect(output).toContain("universal@3#stable-failure-dispatch");
  expect(output).toContain("Policy weight");
  expect(output).not.toMatch(/Policy scope|Test maintenance/u);
  expect(report.testTrends).toBeUndefined();
  expect(report.health.pressure).toBeUndefined();
  const python = yield* status(root, "src/error.py", true);
  expect(text(python.report)).not.toMatch(/typescript@|stable-failure-dispatch/u);
  const all = yield* status(root, null, true);
  expect(text(all.report)).toContain("Policy scope");
  expect(text(all.report)).toContain("Test maintenance");
});

const child = "pkg/.contracts/send/CONTRACT.md";
const policy = `---
id: send
kind: function
owner: team
governs: ["src/**", "!src/skip.ts"]
example: {path: src/send.ts, export: send, shape: function}
entries: {runtime: [src/main.ts]}
checks: {once: [bun, check.ts]}
---
# Delivery
## Send once {#once}
Implements [Retry](../../../.contracts/base/CONTRACT.md#retry).
## Stop on cancel {#cancel}
Never retry a cancelled send.`;

scenario(
  "the browser projects authored ranges, coverage, enforcement and inherited rules",
  function* ({ root, write }) {
    yield* write(
      ".contracts/base/CONTRACT.md",
      '---\nid: base\nkind: machine\nowner: team\ngoverns: ["**/*.ts"]\n---\n## Retry {#retry}\nKeep state.',
    );
    yield* write(child, policy.replaceAll("\n", "\r\n"));
    yield* write("pkg/check.ts", "import './check-helper'");
    yield* write("pkg/check-helper.ts", "export {}");
    yield* write("pkg/src/skip.ts", "export {}");
    yield* write("pkg/src/main.ts", "export {}");
    yield* write("pkg/src/send.ts", "export function send() {}");
    yield* write("tenet.toml", config("universal@3", "typescript@2"));
    const { report } = yield* status(root, null, true);
    if (!report.inventory) throw new Error("Missing inventory");
    const doc = report.inventory.contracts.find((c) => c.id === "send");
    expect(doc).toMatchObject({
      title: "Delivery",
      matched: 2,
      patterns: [
        { kind: "include", matches: 3 },
        { kind: "exclude", matches: 1 },
      ],
      example: { visibility: { state: "nominated" } },
      clauses: [
        {
          heading: "Send once",
          parents: ["base#retry"],
          command: ["bun", "check.ts"],
          checkFiles: ["pkg/check-helper.ts", "pkg/check.ts"],
          range: { startLine: 11, endLine: 12 },
        },
        { id: "send#cancel", command: null },
      ],
    });
    const pack = report.inventory.packs.find((p) => p.id === "universal@3");
    expect(pack?.parents).toEqual(["universal@1", "universal@2"]);
    const view = text(report);
    for (const { rule } of report.inventory.packs.flatMap((p) => p.rules))
      expect(view).toContain(rule.clause);
    const drill = text((yield* status(root, child, true)).report);
    for (const token of ["base#retry", "send#cancel", "pkg/check-helper.ts", "Nominated"])
      expect(drill).toContain(token);
    const source = (yield* status(root, "pkg/src/next.ts", true)).report;
    expect(source.guide?.clauses).toEqual(["send#once", "send#cancel", "base#retry"]);
    expect(source.guide?.example).toBeNull();
    expect(source.edits).toContainEqual({ path: "pkg/src/main.ts", reason: "runtime entry" });
    expect(text(source)).toContain("verification pending");
  },
);

scenario(
  "missing, unsafe, out-of-scope and foreign examples stay withheld even without a check",
  function* ({ root, write }) {
    const contract = ".contracts/api/CONTRACT.md";
    const path = "src/send.ts";
    const source = "export function send() {}";
    const spec =
      '---\nid: api\nkind: function\nowner: team\ngoverns: ["src/**"]\nexample: {path: src/send.ts, export: send, shape: function}\n---\n## Deliver {#send}\nSend once.';
    const withheld = { example: { visibility: { state: "withheld" } } };
    yield* write(contract, spec);
    for (const body of [
      null,
      "export function other() {}",
      "export function send() {eval(code)}",
      "// ⚠ HAZARD\n" + source,
    ]) {
      if (body) yield* write(path, body);
      const { report } = yield* status(root, "src/new.ts", false);
      expect(report.inventory?.contracts[0]).toMatchObject(withheld);
      expect(report.guide?.example).toBeNull();
    }
    yield* write(path, source);
    yield* write(contract, spec.replace("src/**", "src/new.ts"));
    expect((yield* status(root, null, false)).report.inventory?.contracts[0]).toMatchObject(
      withheld,
    );
    yield* write(contract, spec);
    yield* write("src/package.json", '{"name":"foreign"}');
    expect((yield* status(root, contract, false)).report.inventory?.contracts[0]).toMatchObject(
      withheld,
    );
  },
);
