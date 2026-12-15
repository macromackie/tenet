import { Effect } from "effect";
import { assess, observation } from "./assess.ts";
import { checkError } from "./errors.ts";
import type { Job } from "./index.ts";
import { analysis, query, type Subject } from "./targets.ts";

export const embedded = Effect.fnUntraced(function* (job: Job, subject: Subject) {
  const { view, policy, item } = subject;
  const trace = yield* query(
    view,
    "embedded",
    { ...item, policy: policy.digest },
    {
      kind: "derived",
      incremental:
        item.clause === "universal@1#file-ceiling" ||
        item.clause === "universal@1#function-ceiling",
      evaluate: (read) =>
        job.analyzers.inspect(analysis(subject, read), item).pipe(Effect.mapError(checkError)),
      output: (raw) => observation(raw, item, view.snapshot.id),
      reusable: (obs) => obs.gap === null,
    },
  );
  return assess(item, trace);
});
