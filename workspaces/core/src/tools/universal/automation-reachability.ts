import { Effect } from "effect";
import type { RegressionCheck } from "../inspection.ts";
import { automation } from "../../contracts/index.ts";

export const automationReachability: RegressionCheck = {
  inspect: Effect.fnUntraced(function* (check) {
    const { graph, candidates, live } = yield* automation(check.ctx);
    for (const message of graph.gaps) check.gaps.add(message);
    if (candidates.isSubsetOf(live.reached)) return;
    for (const message of live.unresolved.values()) check.limitation(message);
    for (const path of candidates) {
      if (live.reached.has(path)) continue;
      if ([...live.unresolved.keys()].some((prefix) => path.startsWith(prefix))) continue;
      if (graph.gaps.length) {
        check.limitation(path + ": incomplete entry point resolution");
        continue;
      }
      check.fail(
        path,
        "No maintained entry point reaches " + path,
        "This automation can drift without being exercised.",
        path,
        "Remove the unused file or connect it to its task, discovery rule or documented operator command.",
      );
    }
  }),
};
