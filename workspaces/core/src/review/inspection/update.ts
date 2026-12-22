import { Effect, Schema } from "effect";
import type { PlanClaim } from "../../contracts/index.ts";
import { committed } from "../journal/assignment-entry.ts";
import { policies } from "./excerpts.ts";
import { acceptableIds, actions, listing } from "./checklist-view.ts";
import { select } from "../journal/claim-parts.ts";
import { handle, pendingProbes } from "../journal/handles.ts";
import {
  decode,
  missingEvidence,
  problem,
  reduce,
  type Evidence,
  type Op,
  type Part,
} from "../../check/index.ts";
import { submit } from "../journal/pi-document.ts";
import { op, decisions } from "./citations.ts";
import { Finish, Update, Report, Input, result, page, type Call } from "../journal/protocol.ts";
const accepted = Effect.fnUntraced(function* (
  c: Call,
  input: Pick<typeof Finish.Type, "accept" | "acceptAll">,
) {
  if (input.acceptAll && input.accept?.length)
    return yield* problem("Use either accept or acceptAll, not both");
  return input.acceptAll ? acceptableIds(c.doc) : (input.accept ?? []);
});
const applyUpdate = Effect.fnUntraced(function* (c: Call, raw: unknown, finish: boolean) {
  const input = finish
    ? { ...(yield* decode(Finish, raw)), reopen: [] }
    : yield* decode(Update, raw);
  const decide = yield* decisions(c, input.decide ?? []);
  const accept = yield* accepted(c, input);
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
    { ...reply, ...actions(doc, probes), outstanding, probes, challenges, finished },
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
      ...actions(c.doc, probes),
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

function reportErrors(c: Call, op: Op, errors: readonly string[]) {
  const { command } = op;
  if (command.kind !== "report") return { errors };
  const labels: string[] = [];
  for (const d of command.decisions) {
    const label = handle(c.job.plan.claims, d.part.claim);
    if (command.decisions.length === 1)
      return { decision: d, errors: errors.map((e) => label + " — " + e) };
    labels.push(label);
    const single = { ...op, command: { ...command, decisions: [d] } };
    const { reply } = reduce(c.job.plan, c.job.probes.menu, c.doc, single);
    if (!reply.ok) return { decision: d, errors: reply.errors.map((e) => label + " — " + e) };
  }
  return { errors: errors.map((e) => labels.join(", ") + " — " + e) };
}

const deliveredPolicies = Effect.fnUntraced(function* (c: Call, part: Part) {
  const candidates = c.doc.evidence.filter(
    (e) =>
      e.kind === "policy" &&
      e.claim === part.claim &&
      e.attempt === part.attempt &&
      e.conversation === c.api.conversationId &&
      e.task === c.batch?.task &&
      !e.parent &&
      !e.origin &&
      e.consultation,
  );
  const delivered: Evidence[] = [];
  for (const group of Map.groupBy(candidates, (e) => e.call).values()) {
    const ids = group.map((e) => e.id);
    const check = yield* Effect.result(committed(c, ids));
    if (check._tag === "Success") delivered.push(...group);
  }
  return delivered;
});

function policyAdvice(c: Call, rule: PlanClaim, delivered: Evidence[], omitted: string[]) {
  const missing = new Set(missingEvidence(c.job.plan, rule, delivered));
  const ready = [];
  const needed = [];
  for (const { side, path } of policies(rule)) {
    const label = side + " " + path;
    const matches = delivered.filter((e) => e.side === side && e.location?.path === path);
    if (missing.has("policy " + label) || missing.has("policy")) {
      needed.push(label);
      continue;
    }
    const ids = policyRefs(c, rule, matches);
    if (ids)
      ready.push(
        label + " " + ids + (omitted.includes("policy " + label) ? " (missing from refs)" : ""),
      );
  }
  const advice = [];
  if (needed.length) {
    const joiner = rule.scope === "equivalence" ? ", " : " or ";
    advice.push("Read missing or incomplete policy " + needed.join(joiner) + ".");
  }
  if (ready.length) advice.push("Cite complete policy refs " + ready.join(", ") + ".");
  return advice.join(" ");
}

function policyRefs(c: Call, rule: PlanClaim, matches: Evidence[]) {
  const whole = matches.filter((e) => !e.truncated && e.excerpt === e.source);
  if (whole.length) return whole.map((e) => e.id).join(" or ");
  if (rule.scope !== "equivalence" && missingEvidence(c.job.plan, rule, matches).includes("policy"))
    return;
  return matches.map((e) => e.id).join(" + ");
}

const rejected = Effect.fnUntraced(function* (
  c: Call,
  errors: readonly string[],
  part?: Part,
  refs: readonly string[] = [],
) {
  const rule = c.job.plan.claims.find((r) => r.id === part?.claim);
  const [first, ...rest] = errors;
  if (first && rule && part) {
    const cited = c.doc.evidence.filter(
      (e) => e.kind === "policy" && e.conversation === c.api.conversationId && refs.includes(e.id),
    );
    const omitted = missingEvidence(c.job.plan, rule, cited);
    if (omitted.some((item) => item.startsWith("policy")) || first.includes("delivered E ref")) {
      const advice = policyAdvice(c, rule, yield* deliveredPolicies(c, part), omitted);
      if (advice) errors = [first.replace(/\.?$/u, ". ") + advice, ...rest];
    }
  }
  return result({ ok: false, ids: [], complete: false, errors });
});
const reportInput = Effect.fnUntraced(function* (raw: unknown) {
  const parsed = yield* Effect.result(decode(Report, raw));
  if (parsed._tag === "Success") return parsed.success;
  const list = Schema.Struct({ decisions: Schema.Array(Schema.Unknown) });
  if (Schema.is(list)(raw)) {
    for (const [i, d] of raw.decisions.entries()) {
      const label = Schema.is(Schema.Struct({ claim: Schema.String }))(d)
        ? d.claim
        : "Decision " + (i + 1);
      yield* decode(Input, d).pipe(
        Effect.mapError((e) => problem(label + " — " + e.message.slice(0, 256))),
      );
    }
  }
  return yield* parsed.failure;
});
function invalidCitation(c: Call, input: typeof Report.Type, message: string) {
  const failed = input.decisions.find((d) =>
    message.startsWith((d.claim ?? d.part?.claim ?? "Decision") + " — "),
  );
  const ref = failed?.claim ?? failed?.part?.claim;
  const part = ref ? select(c.job, c.doc, ref, c.batch) : undefined;
  const refs = failed?.refs?.filter((id) => typeof id === "string");
  return rejected(c, [message], part, refs);
}
export const report = Effect.fn("tenet.review.report")(function* ({
  c,
  raw,
}: {
  c: Call;
  raw: unknown;
}) {
  const input = yield* reportInput(raw);
  if (!c.batch || input.batch !== c.batch.id) return yield* problem("Invalid batch");
  const prepared = yield* Effect.result(decisions(c, input.decisions));
  if (prepared._tag === "Failure")
    return yield* invalidCitation(c, input, prepared.failure.message);
  const command = { kind: "report" as const, batch: input.batch, decisions: prepared.success };
  const operation = op({ c, command, request: input });
  const { reply } = yield* submit(c, operation);
  if (!reply.ok) {
    const { errors, decision } = reportErrors(c, operation, reply.errors);
    return yield* rejected(c, errors, decision?.part, decision?.refs);
  }
  return result({ ok: true, ids: reply.ids, errors: [] }, reply.ids, input.final);
});
