import { Effect } from "effect";
import type * as C from "../contracts/index.ts";
import * as E from "../evidence/index.ts";
import * as K from "../kernel/index.ts";

function supported(value: K.Json, item: C.Obligation, snapshot: K.Digest) {
  if (value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value !== "object") return true;
  if (!Object.keys(value).length) return false;
  const { subject, target, requirement } = item;
  const expected: Record<string, string> = { subject, target, file: target, requirement, snapshot };
  return Object.entries(value).every(
    ([key, field]) => !Object.hasOwn(expected, key) || field === expected[key],
  );
}

export const observation = Effect.fnUntraced(function* (
  raw: unknown,
  item: C.Obligation,
  snapshot: K.Digest,
) {
  const value = yield* E.decodeEvidence(E.Observation, raw).pipe(
    Effect.mapError((cause) => new K.QueryInvalidError({ message: cause.message, cause })),
  );
  const { id, failures, gap, support } = value;
  if (id !== item.id)
    return yield* new K.QueryInvalidError({ message: "Observation does not match obligation" });
  if ((failures.length || gap === null || support !== null) && !supported(support, item, snapshot))
    return yield* new K.QueryInvalidError({ message: "Missing or mismatched observation support" });
  return value;
});

export function unverified(id: K.Digest, reason: string): E.ObligationAssessment {
  return { id, outcome: "unverified", reason: reason.trim() || "No usable evidence" };
}

function verifier({ binding, clause }: C.Obligation) {
  switch (binding.kind) {
    case "native":
      return "native:" + binding.tool;
    case "declared":
      return "declared:" + clause;
    case "embedded":
      return "embedded:" + binding.rule;
    case "semantic":
      return null;
  }
}

export function assess(
  obligation: C.Obligation,
  trace: K.Trace<C.Observation>,
): E.ObligationAssessment {
  const { id } = obligation;
  const { failures, gap } = trace.value;
  const name = verifier(obligation);
  if (!name) return unverified(id, "Expected a mechanical obligation");
  const proof = { obligation, verifier: name, trace };
  if (failures.length) return { id, outcome: "violated", proof };
  if (gap !== null) return { id, outcome: "unverified", reason: gap, support: trace.value.support };
  return { id, outcome: "holds", proof };
}
