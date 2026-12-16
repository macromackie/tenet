import { Effect } from "effect";
import { checkerIssues } from "../../contracts/index.ts";
import type { Inspection } from "../inspection.ts";

export const verifiableEnforcement = Effect.fnUntraced(function* (check: Inspection) {
  const doc = check.ctx.policy.contracts.find((c) => c.id === check.item.id);
  if (!doc) return void check.gaps.add("Missing contract " + check.item.id);
  for (const { target, line, kind, reason, empty } of yield* checkerIssues({
    view: check.ctx,
    doc,
  })) {
    if (reason === "unresolved") {
      check.gaps.add(doc.path + " cannot statically verify " + target + ".");
      continue;
    }
    const detail = empty ? " " + empty + " exports an empty rules array." : "";
    check.fail(
      { path: doc.path, line, column: 1 },
      "Missing " + kind + " enforcement for " + target + "." + detail,
      "The contract promises a check that is absent.",
      JSON.stringify([doc.id, kind, target]),
    );
  }
});
