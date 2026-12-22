import { type Cause, Effect, Queue, Schema as S, Semaphore, Stream } from "effect";
import { decode, problem, type ChecklistDoc, type ReviewJob } from "../../check/index.ts";
import { durable, redact } from "../journal/review-errors.ts";
import { document } from "../journal/pi-document.ts";
import { resolve } from "../journal/handles.ts";
import { draftState } from "../journal/checklist-state.ts";
import { pendingGroups, unreported } from "./pending-groups.ts";
import { startRequired } from "../inspection/probe.ts";
import { liveBatch, DispatchResult, type Call } from "../journal/protocol.ts";
import { summary, type Request, type Invocation, type Dispatch } from "./worker-summary.ts";

function reviewSlots(limit: number) {
  return limit > 2 ? limit - 1 : limit;
}
export function atCapacity(doc: ChecklistDoc, limit: number, verification: boolean) {
  const active = doc.batches.filter(liveBatch);
  if (active.length >= limit) return true;
  return !verification && active.filter((b) => !b.proposal).length >= reviewSlots(limit);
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
  if (rows?.some((row) => !c.job.plan.claims.some((rule) => rule.row === row)))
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
    if (old) for (const p of c.doc.proposals) if (old.reports.includes(p.decision)) notify(p.id);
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
export const fanout = Effect.fnUntraced(function* ({
  c,
  setup,
  input,
}: Invocation & { input: Request }) {
  const work = yield* groups({ c, input });
  const concurrency = setup.options.limits.maxConcurrency;
  const queue = yield* Queue.make<string, Cause.Done>();
  const seen = new Set<string>();
  const notify = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    Queue.offerUnsafe(queue, id);
  };
  const parent = { c, setup, input, notify, owners: new Set<number>(), errors: new Set<string>() };
  const slots = yield* Semaphore.make(concurrency);
  const run = (task: Parameters<typeof launch>[0]) => launch(task).pipe(slots.withPermits(1));
  const width = reviewSlots(concurrency);
  const workers = Effect.forEach(
    work,
    (claims, index) => run({ parent, claims, key: "group-" + index }),
    { concurrency: width, discard: true },
  ).pipe(Effect.ensuring(Queue.end(queue)));
  const confirmations = Stream.fromQueue(queue).pipe(
    Stream.mapEffect(
      (proposal) => run({ parent: { ...parent, input: { proposal } }, claims: [], key: proposal }),
      { concurrency, unordered: true },
    ),
    Stream.runDrain,
  );
  const probes = input.probes ? startRequired(c) : Effect.succeed([]);
  const [, , started] = yield* Effect.all([workers, confirmations, probes], {
    concurrency: "unbounded",
  });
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
