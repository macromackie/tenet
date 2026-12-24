import { expect, test } from "bun:test";
import type { Tx } from "../src/db.ts";
import { endPasses } from "../src/passes.ts";

const desk = { id: "member-1", roles: [{ branchId: "harbour", role: "desk" as const }] };

test("ending the passes of a loan leaves an audit entry for each", async () => {
  const audited: unknown[] = [];
  const tx: Tx = {
    query: async <Row>(text: string, values: unknown[] = []) => {
      if (text.startsWith("insert into audit_entries")) audited.push(values);
      return (text.startsWith("update passes") ? [{ id: "pass-1" }, { id: "pass-2" }] : []) as Row[];
    },
  };
  await endPasses(tx, desk, "loan-1");
  expect(audited).toEqual([
    ["member-1", "pass.ended", "pass-1", { loanId: "loan-1" }],
    ["member-1", "pass.ended", "pass-2", { loanId: "loan-1" }],
  ]);
});
