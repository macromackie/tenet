import { Effect } from "effect";
import type { Inspection } from "../inspection.ts";

export function canonicalExampleCoverage(check: Inspection) {
  return Effect.sync(() => {
    const { item } = check;
    if (!item.nominated)
      check.fail(
        item.path ?? item.target,
        "No canonical example for " + item.target + ".",
        "Contributors have no nominated implementation to follow.",
        item.id,
      );
  });
}
