import { Effect } from "effect";
import { actions, listing } from "./checklist.ts";
import { select } from "./parts.ts";
import { handle, pendingProbes } from "./handles.ts";
import { decode, problem } from "../check/index.ts";
import { type Call, submit } from "./document.ts";
import { op, decisions } from "./citations.ts";
import { Finish, Update, Report, result, page } from "./protocol.ts";
const applyUpdate = Effect.fnUntraced(function* (c: Call, raw: unknown, finish: boolean) {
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
  c.doc = doc;
  const challenges = doc.proposals.filter((p) => p.status === "open").map((p) => p.id);
  const probes = pendingProbes(c.job, doc);
  const finished = finish && reply.ok && doc.phase === "finishing";
  const outstanding = reply.outstanding.map((id) => handle(c.job.plan.claims, id));
  if (!reply.ok || (finish && !finished)) return recovery(c, reply.errors, reply.ids);
  return result(
    { ...reply, ...actions(c.job, doc), outstanding, probes, challenges, finished },
    reply.ids,
    finished,
  );
});
function recovery(c: Call, errors: readonly string[], ids: readonly string[] = []) {
  const open = listing(c.job, c.doc);
  const details = page(open, 0, 30, 10000);
  const probes = pendingProbes(c.job, c.doc);
  return result(
    {
      ...actions(c.job, c.doc),
      ok: false,
      complete: false,
      finished: false,
      ids,
      errors: errors.length
        ? errors.map((e) => e.slice(0, 512))
        : ["Work remains. Only new decisions are needed."],
      outstanding: open.slice(0, 120).map((x) => x.id),
      diagnostics: details.items,
      next: details.next,
      truncated: details.truncated,
      probes: probes.slice(0, 40),
      probeCount: probes.length,
      challenges: c.doc.proposals
        .filter((p) => p.status === "open")
        .slice(0, 50)
        .map((p) => p.id),
    },
    ids,
  );
}
export const update_checklist = Effect.fn("tenet.review.update_checklist")(function* (
  c: Call,
  raw: unknown,
  finish: boolean,
) {
  return yield* applyUpdate(c, raw, finish).pipe(
    Effect.catch((e) => Effect.succeed(recovery(c, [e.message]))),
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

export const report = Effect.fn("tenet.review.report")(function* ({
  c,
  raw,
}: {
  c: Call;
  raw: unknown;
}) {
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
