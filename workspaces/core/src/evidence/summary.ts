import { Schema } from "effect";
import { Mode, Scope } from "../contracts/index.ts";
import { Digest } from "../kernel/index.ts";
import { Token } from "./decode.ts";
import { Coverage, Provenance } from "./report.ts";
import type { Sealed } from "./seal.ts";

export const RunSummary = Schema.Struct({
  ...Provenance.fields,
  run: Token,
  seal: Digest,
  snapshot: Digest,
  policy: Digest,
  mode: Mode,
  scope: Scope,
  complete: Schema.Boolean,
  coverage: Coverage,
  findings: Schema.Natural,
  exit: Schema.Literals([0, 1, 2, 3, 130]),
}).check(
  Schema.makeFilter(
    ({ coverage: c }) =>
      c.applicable === c.requested + c.excluded &&
      c.requested === c.holds + c.violated + c.unverified &&
      c.reused <= c.holds + c.violated,
  ),
);
export type RunSummary = typeof RunSummary.Type;

export function verdict({ manifest, report }: Sealed): RunSummary["exit"] {
  if (manifest.end === "cancelled") return 130;
  if (manifest.end === "failed") return 3;
  if (report.coverage.violated) return 1;
  return report.complete ? 0 : 2;
}

export function summarize(sealed: Sealed): RunSummary {
  const { report, manifest } = sealed;
  const { run, snapshot, mode, scope, complete, coverage } = report;
  const inputs = Schema.decodeUnknownSync(Provenance)(report);
  return {
    ...inputs,
    run,
    seal: manifest.digest,
    snapshot,
    policy: manifest.inventory.policy,
    mode,
    scope,
    complete,
    coverage,
    findings: report.findings.length,
    exit: verdict(sealed),
  };
}
