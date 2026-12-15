import { Effect, Struct } from "effect";
import type * as C from "../contracts/index.ts";
import { invalid } from "./errors.ts";
import { findingFingerprint } from "./fingerprint.ts";
import type { Proof } from "./proof.ts";
import type { Finding, Row } from "./report.ts";

type Pending = Omit<Finding, "id" | "ask"> & { obligationId: Row["id"] };

function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function rowOrder(a: Row, b: Row) {
  return (
    compare(a.clause, b.clause) ||
    compare(a.subject, b.subject) ||
    compare(a.scope, b.scope) ||
    compare(a.id, b.id)
  );
}

function order(a: Pending, b: Pending) {
  return (
    compare(a.clause, b.clause) ||
    compare(a.path, b.path) ||
    a.line - b.line ||
    a.column - b.column ||
    compare(a.fingerprint, b.fingerprint) ||
    compare(a.obligationId, b.obligationId)
  );
}

type Evidence = Pick<Proof, "obligation" | "verifier"> & { trace: Pick<Proof["trace"], "value"> };

export const findings = Effect.fnUntraced(function* (
  run: string,
  obligations: readonly Row[],
  proofs: ReadonlyMap<string, Evidence>,
  mode: C.Mode,
) {
  const pending: Pending[] = [];
  for (const row of obligations) {
    if (row.outcome !== "violated") continue;
    const [key] = row.evidence;
    const proof = proofs.get(key);
    if (!proof) return yield* invalid("Missing finding proof");
    const { obligation, verifier, trace } = proof;
    for (const defect of trace.value.failures) {
      pending.push({
        ...Struct.omit(defect, ["anchor", "code"]),
        obligationId: obligation.id,
        fingerprint: findingFingerprint(obligation, defect),
        clause: obligation.clause,
        evidence: [key],
        by: verifier,
      });
    }
  }
  const links: Record<string, Row["id"]> = {};
  if (mode !== "reshape") pending.sort(order);
  const results = pending.map(({ obligationId, ...finding }, index) => {
    const id = `F${index + 1}`;
    links[id] = obligationId;
    return { id, ...finding, ask: `${run}/${id}` };
  });
  return { findings: results, links };
});
