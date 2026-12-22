import { Effect, Exit, Queue, Schema as S } from "effect";
import {
  decode,
  problem,
  type CheckError,
  type ChecklistDoc,
  type ReviewJob,
} from "../../check/index.ts";
import { durable, redact } from "../journal/review-errors.ts";
import { document } from "../journal/pi-document.ts";
import { resolve, planIndex } from "../journal/handles.ts";
import { draftState } from "../journal/checklist-state.ts";
import { pendingGroups, unreported } from "./pending-groups.ts";
import { ordinaryLimit } from "../provider/budget.ts";
import { startRequired } from "../inspection/probe.ts";
import { liveBatch, DispatchResult, type Call } from "../journal/protocol.ts";
import { summary, type Request, type Invocation, type Dispatch } from "./worker-summary.ts";

export function atCapacity(doc: ChecklistDoc, limit: number, verification: boolean) {
  const active = doc.batches.filter(liveBatch);
  if (active.length >= limit) return true;
  return !verification && active.filter((b) => !b.proposal).length >= ordinaryLimit(limit);
}

const Groups = S.Array(S.NonEmptyArray(S.String));
const explicitClaims = Effect.fnUntraced(function* (job: ReviewJob, claims: readonly string[]) {
  const ids = new Set<string>();
  for (const id of claims) {
    const rule = resolve(job.plan.claims, id);
    if (!rule || rule.binding.kind !== "semantic" || ids.has(rule.id))
      return yield* problem("Unknown or duplicate semantic claim");
    ids.add(rule.id);
  }
  return ids;
});
const groups = Effect.fnUntraced(function* ({ c, input }: { c: Call; input: Request }) {
  const { rows, partition, claims } = input;
  if (rows?.some((row) => !planIndex(c.job.plan).rows.has(row)))
    return yield* problem("Unknown row");
  if (claims && !partition) return [claims];
  if (input.parts || input.proposal) return [[]];
  const ids = claims ? yield* explicitClaims(c.job, claims) : undefined;
  const plan = pendingGroups({ ...c, rows, partition, claims: ids });
  const saved = yield* durable(() => c.api.memo("groups", plan, c.context));
  return yield* decode(Groups, saved);
});
function argumentsFor({ input, claims }: { input: Request; claims: readonly string[] }) {
  const { effort, proposal, parts } = input;
  const args: Record<string, import("@earendil-works/chord/json").JsonValue> = {};
  if (proposal) args.proposal = proposal;
  else if (parts) args.parts = parts.map((p) => ({ ...p }));
  else args.claims = [...claims];
  if (effort) args.effort = effort;
  return args;
}
const launch = Effect.fnUntraced(function* ({
  parent,
  claims,
  key,
}: {
  parent: Dispatch;
  claims: readonly string[];
  key: string;
}) {
  const { c, setup, input, notify, owners } = parent;
  const args = argumentsFor({ input, claims });
  const child = yield* durable(() =>
    c.api.executeTool("dispatch", args, c.context, { wait: false, key, progress: false }),
  );
  owners.add(child.taskId);
  if (!input.proposal) {
    setup.confirmations.set(child.taskId, notify);
    const old = c.doc.batches.find((b) => b.task === child.taskId);
    if (old)
      for (const p of c.doc.proposals)
        if (p.status === "open" && old.reports.includes(p.decision)) notify(p.id);
  }
  const response = yield* durable(() => child.result(c.context)).pipe(
    Effect.ensuring(Effect.sync(() => setup.confirmations.delete(child.taskId))),
  );
  const outcome = response.structuredOutput;
  const errors = S.is(DispatchResult)(outcome) ? outcome.errors : ["Worker assignment failed"];
  if (errors.length) {
    for (const message of errors) parent.errors.add(message);
    yield* recordFailure(parent, child.taskId, claims, errors.join(", "));
  }
});
type Event = "wake" | { ordinary: boolean; exit: Exit.Exit<void, CheckError> };
function queueWork(
  parent: Dispatch,
  work: readonly (readonly string[])[],
  confirmations: string[],
) {
  const width = ordinaryLimit(parent.setup.options.limits.maxConcurrency);
  let next = 0;
  return (ordinary: number) => {
    const proposal = confirmations.shift();
    if (proposal) return { parent: { ...parent, input: { proposal } }, claims: [], key: proposal };
    const claims = work[next];
    if (!claims || ordinary >= width) return;
    return { parent, claims, key: "group-" + next++ };
  };
}
const schedule = Effect.fnUntraced(function* (
  next: ReturnType<typeof queueWork>,
  events: Queue.Queue<Event>,
  limit: number,
) {
  let active = 0,
    ordinary = 0;
  for (;;) {
    while (active < limit) {
      const task = next(ordinary);
      if (!task) break;
      const review = !task.parent.input.proposal;
      active++;
      if (review) ordinary++;
      yield* launch(task).pipe(
        Effect.onExit((exit) => Queue.offer(events, { ordinary: review, exit })),
        Effect.forkScoped,
      );
    }
    if (!active) return;
    const event = yield* Queue.take(events);
    if (event === "wake") continue;
    if (Exit.isFailure(event.exit)) return yield* Effect.failCause(event.exit.cause);
    active--;
    if (event.ordinary) ordinary--;
  }
}, Effect.scoped);

export const fanout = Effect.fnUntraced(function* ({
  c,
  setup,
  input,
}: Invocation & { input: Request }) {
  const work = yield* groups({ c, input });
  const events = yield* Queue.make<Event>();
  const seen = new Set<string>();
  const confirmations: string[] = [];
  const notify = (proposal: string) => {
    if (seen.has(proposal)) return;
    seen.add(proposal);
    confirmations.push(proposal);
    Queue.offerUnsafe(events, "wake");
  };
  const parent = { c, setup, input, notify, owners: new Set<number>(), errors: new Set<string>() };
  const probes = input.probes ? startRequired(c) : Effect.succeed([]);
  const next = queueWork(parent, work, confirmations);
  const [, started] = yield* Effect.all(
    [schedule(next, events, setup.options.limits.maxConcurrency), probes],
    {
      concurrency: 2,
    },
  );
  for (const { outcome } of started)
    if (outcome._tag === "Failure") parent.errors.add(outcome.failure.message.slice(0, 256));
  return yield* summary(parent, started.length);
});

function missingClaims(
  doc: ChecklistDoc,
  task: number,
  input: Request,
  requested: readonly string[],
  job: ReviewJob,
) {
  const batch = doc.batches.find((b) => b.task === task);
  if (!batch) {
    if (input.proposal)
      return doc.proposals.filter((p) => p.id === input.proposal).map((p) => p.claim);
    const refs = input.parts?.map((p) => p.claim) ?? requested;
    return refs.flatMap((ref) => resolve(job.plan.claims, ref)?.id ?? []);
  }
  return unreported(doc, batch);
}

function recordFailure(
  { c, input }: Dispatch,
  task: number,
  requested: readonly string[],
  reason: string,
) {
  return durable(() =>
    c.api.commit(async (tx) => {
      const draft = await tx.doc(document);
      const doc = draftState(c.job, draft.state);
      const claims = missingClaims(doc, task, input, requested, c.job);
      draft.failures ??= {};
      draft.failures[String(task)] = {
        reason: redact(reason),
        claims: [...new Set(claims)],
        proposal: input.proposal ?? null,
      };
    }, c.context),
  );
}
