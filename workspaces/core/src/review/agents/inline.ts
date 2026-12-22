import { Effect } from "effect";
import { problem, type Batch } from "../../check/index.ts";
import { assignment } from "./worker-assignment.ts";
import { redact } from "../journal/review-errors.ts";
import { deliveryLimit, envelope, type Call } from "../journal/protocol.ts";
import { pointers } from "../inspection/excerpts.ts";

const guide =
  "Pointers only. Read policy and file by claim, side and path. Pass diff or symbols to read for changed paths. Cite returned E refs.";

export const inline = Effect.fn("tenet.review.assignment")(function* (
  { job, doc }: Call,
  b: Batch,
) {
  const header = assignment(job, doc, b);
  const items = [];
  let remaining = deliveryLimit - Buffer.byteLength(envelope({ ...header, guide, items: [] }, []));
  if (remaining < 0) {
    const work = header.work.map((p) => p && { ...p, subjects: [], policyPaths: [], tools: [] });
    const content = redact(
      envelope({ ...header, work, items: [], guide, truncated: true, complete: false }, []),
    );
    if (Buffer.byteLength(content) > deliveryLimit)
      return yield* problem("Split this oversized assignment");
    return { content };
  }
  const choices = yield* pointers(job, b);
  for (const item of choices) {
    const cost = Buffer.byteLength(JSON.stringify(item)) + 1;
    if (cost > remaining) continue;
    remaining -= cost;
    items.push(item);
  }
  const truncated = items.length < choices.length;
  const content = redact(
    envelope({ ...header, guide, items, truncated, complete: !truncated }, []),
  );
  if (Buffer.byteLength(content) > deliveryLimit)
    return yield* problem("Split this oversized assignment");
  return { content };
});
