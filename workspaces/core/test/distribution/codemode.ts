import { expect } from "bun:test";
import { Schema as S } from "effect";
import { CheckDiagnostics } from "../../src/check/diagnostics.ts";
import { manifest, project, report } from "./isolation.ts";

const Probe = S.Struct({
  delivered: S.Literal("host:embedded"),
  active: S.Literal(0),
  scripted: S.Literal(2),
  diagnostics: CheckDiagnostics,
});

export function codemode(installed: string) {
  const { cwd, run, write } = project(installed, "probe");
  write("fixture.ts", "export const enabled = true;");
  write(
    ".contracts/fixture/CONTRACT.md",
    [
      "---",
      "id: fixture",
      "kind: machine",
      "owner: team",
      'governs: ["fixture.ts"]',
      "---",
      "## Offline {#offline}",
      "Verify the frozen fixture.",
    ].join("\n"),
  );
  const before = manifest(cwd);
  const { stdout, stderr } = run(2, "check", "--all", "--json");
  expect(manifest(cwd, true)).toEqual(before);
  const { spend, complete } = report(stdout);
  expect(complete).toBeFalse();
  expect(spend.usd).toBe(0);
  const records = [...stderr.matchAll(/^tenet\.runtime (.+)$/gmu)];
  expect(records, stderr).toHaveLength(1);
  const receipt = S.decodeUnknownSync(S.fromJsonString(Probe), { onExcessProperty: "error" })(
    records[0]?.[1],
  );
  expect(receipt.diagnostics.phaseCount).toBeGreaterThan(0);
  expect(receipt.diagnostics.peakTasks).toBeGreaterThan(0);
  expect(receipt.diagnostics.partial).toBeFalse();
  expect(receipt.diagnostics.reports).toBe(0);
  return { ...receipt, paid: spend.requests };
}
