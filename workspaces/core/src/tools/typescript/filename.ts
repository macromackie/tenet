import { Effect } from "effect";
import { evaluateName } from "../../contracts/index.ts";
import type { Inspection } from "../inspection.ts";

export const filenameGrammar = Effect.fnUntraced(function* (check: Inspection) {
  const {
    path,
    ctx: { graph, snapshot, policy },
  } = check;
  const owner = check.resolved(yield* graph.owner(path));
  const name = evaluateName({
    path,
    owner,
    snapshot,
    role: "production",
    filenameRoles: policy.config?.policy.filenameRoles,
  });
  if (name.conforms === false)
    check.fail(
      path,
      name.reason ?? check.rule.text,
      "The path breaks the source naming convention.",
      path,
      name.suggestion ? "Rename to " + name.suggestion + "." : check.rule.text,
    );
});
