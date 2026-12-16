import { Effect } from "effect";
import { decode, problem } from "../check/index.ts";
import { type Call, submit } from "./document.ts";
import { op, decisions } from "./citations.ts";
import { Report, result } from "./protocol.ts";
export const report = Effect.fn("tenet.review.report")(function* (c: Call, raw: unknown) {
  const input = yield* decode(Report, raw);
  if (!c.batch || input.batch !== c.batch.id) return yield* problem("Invalid batch");
  const command = {
    kind: "report" as const,
    batch: input.batch,
    decisions: yield* decisions(c, input.decisions),
  };
  const { reply } = yield* submit(c, op({ c, command, request: input }));
  return result(
    { ok: reply.ok, ids: reply.ids, errors: reply.errors },
    reply.ids,
    reply.ok && input.final,
  );
});
