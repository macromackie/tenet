import { Effect } from "effect";
import { problem, type Batch } from "../../check/index.ts";
import { assignment } from "./worker-assignment.ts";
import { redact } from "../journal/review-errors.ts";
import { deliveryLimit, envelope, type Call } from "../journal/protocol.ts";
import { pointers } from "../inspection/excerpts.ts";

const guide =
  "Resolve path keys in paths. Read policy and file by claim, side and full path. Only diff:true has a diff. Use graph facts for symbols. Cite returned E refs.";

export const inline = Effect.fn("tenet.review.assignment")(function* (
  { job, doc }: Call,
  b: Batch,
) {
  const ids = new Map<string, string>();
  const paths: Record<string, string> = {};
  function key(path: string) {
    return ids.getOrInsertComputed(path, () => {
      const id = "f" + (ids.size + 1);
      paths[id] = path;
      return id;
    });
  }
  const header = assignment(job, doc, b, key);
  const items = [];
  const base = { ...header, guide, paths };
  let remaining = deliveryLimit - Buffer.byteLength(envelope({ ...base, items: [] }, []));
  if (remaining < 0) {
    const work = header.work.map(
      (p) => p && { ...p, subjects: [], policyPaths: [], tools: [], equivalence: undefined },
    );
    const content = redact(
      envelope({ ...header, work, items: [], guide, truncated: true, complete: false }, []),
    );
    if (Buffer.byteLength(content) > deliveryLimit)
      return yield* problem("Split this oversized assignment");
    return { content };
  }
  const choices = yield* pointers(job, b);
  for (const item of choices) {
    const id = ids.get(item.path) ?? "f" + (ids.size + 1);
    const pointer = { ...item, path: id };
    const extra = ids.has(item.path) ? 0 : Buffer.byteLength(JSON.stringify({ [id]: item.path }));
    const cost = Buffer.byteLength(JSON.stringify(pointer)) + 1 + extra;
    if (cost > remaining) continue;
    remaining -= cost;
    key(item.path);
    items.push(pointer);
  }
  const truncated = items.length < choices.length;
  const content = redact(envelope({ ...base, items, truncated, complete: !truncated }, []));
  if (Buffer.byteLength(content) > deliveryLimit)
    return yield* problem("Split this oversized assignment");
  return { content };
});
