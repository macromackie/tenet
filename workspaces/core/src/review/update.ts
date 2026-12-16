import { Effect } from "effect";
import { select } from "./parts.ts";
import { handle } from "./handles.ts";
import { decode, problem } from "../check/index.ts";
import { type Call, submit } from "./document.ts";
import { op, decisions } from "./citations.ts";
import { Finish, Update, result } from "./protocol.ts";
export const update_checklist = Effect.fn("tenet.review.update_checklist")(function* (
  c: Call,
  raw: unknown,
  finish: boolean,
) {
  const input = finish
    ? { ...(yield* decode(Finish, raw)), reopen: [] }
    : yield* decode(Update, raw);
  const decide = yield* decisions(c, input.decide ?? []);
  const accept = input.accept ?? [];
  const reopen = yield* selections(c, input.reopen);
  const command = !finish
    ? { kind: "update" as const, accept, decide, reopen }
    : { kind: "finish" as const, accept, decide };
  const { reply, doc } = yield* submit(c, op({ c, command, request: input }));
  const challenges = doc.proposals.filter((p) => p.status === "open").map((p) => p.id);
  const finished = finish && reply.ok && doc.phase === "finishing";
  const outstanding = reply.outstanding.map((id) => handle(c.job.plan.claims, id));
  return result(
    { ...reply, complete: finish ? finished : reply.ok, outstanding, challenges, finished },
    reply.ids,
    finished,
  );
});
const selections = Effect.fnUntraced(function* (c: Call, targets: (typeof Update.Type)["reopen"]) {
  const reopen = [];
  for (const target of targets ?? []) {
    const part = select(c.job, c.doc, target);
    if (!part) return yield* problem("Unknown claim");
    reopen.push(part);
  }
  return reopen;
});
