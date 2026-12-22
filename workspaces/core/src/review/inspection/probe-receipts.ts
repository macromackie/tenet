import { Effect } from "effect";
import { verifyReceipt, type Archive, type ChecklistDoc } from "../../check/index.ts";
import { observations, type ProbeReceipt } from "../../tools/index.ts";
import type { Digest } from "../../snapshot/index.ts";

export function recorded(r: ProbeReceipt) {
  return observations(r).map(({ diagnostic, basis }) => ({ ...diagnostic, basis }));
}
export const verifiedReceipts = Effect.fnUntraced(function* (archive: Archive, doc: ChecklistDoc) {
  const receipts = new Map<Digest, ProbeReceipt>();
  for (const { target, object } of doc.settledProbes)
    receipts.set(object, yield* verifyReceipt(archive, target, object));
  return receipts;
});
