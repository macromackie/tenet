import {
  type Cause,
  type Context as Services,
  Effect,
  Queue,
  Schema as S,
  Semaphore,
  Stream,
} from "effect";
import { defineTool, type ToolRegistration } from "@earendil-works/pi-durable";
import { decode, problem, type ReviewJob } from "../check/index.ts";
import { durable } from "./errors.ts";
import { authorize, document, readState, type Call } from "./document.ts";
import { declarations, parameters } from "./declarations.ts";
import { handle } from "./handles.ts";
import { actions, checklist, pendingGroups } from "./checklist.ts";
import { readToolResult } from "./delivery.ts";
import { read } from "./read.ts";
import { probe, startRequired, type receiptTask } from "./probe.ts";
import type { Catalog } from "./models.ts";
import { DelegateObject, result } from "./protocol.ts";
import { delegate, settle, type Agents } from "./delegate.ts";
import { update_checklist, report } from "./update.ts";
import type { ReviewOptions } from "./provider.ts";
import type { Assignments, Role } from "./tracing.ts";
type Setup = {
  agent: Agents;
  confirmations: Map<number, (proposal: string) => void>;
  receipts: ReturnType<typeof receiptTask>;
  job: ReviewJob;
  options: ReviewOptions;
  role: Role;
  assignments: Assignments;
  models: Catalog["models"];
};
function invoke(c: Call, setup: Setup, name: string, raw: unknown) {
  switch (name) {
    case "checklist":
      return checklist(c, raw);
    case "read_tool_result":
      return readToolResult(c, raw);
    case "probe":
      return probe(c, raw, setup.receipts);
    case "delegate":
      return dispatch({ c, setup, raw });
    case "dispatch":
      return delegate(c, setup, raw, true);
    case "report":
      return report({ c, raw }).pipe(
        Effect.tap((response) =>
          Effect.sync(() => {
            const notify = c.batch && setup.confirmations.get(c.batch.task);
            if (notify && S.is(Reported)(response.details))
              for (const id of response.details.refs) if (id.startsWith("V")) notify(id);
          }),
        ),
      );
    case "finish":
    case "update":
      return update_checklist(c, raw, name === "finish");
    default:
      return read(c, name, raw);
  }
}
export function tools(setup: Setup, services: Services.Context<never>): ToolRegistration[] {
  const run = Effect.runPromiseWith(services);
  const list = declarations(setup.role).map((d) =>
    d.name === "delegate"
      ? {
          ...d,
          parameters: parameters(Request),
          description:
            "Choose selection (all open semantic claims), rows (contract names), claims, parts or proposal. Partition by claim or auto (group by row). Start probes and confirm new proposals concurrently. Omit effort for default.",
        }
      : d,
  );
  if (setup.role === "coordinator")
    list.push({
      name: "dispatch",
      description: "Run one assignment",
      parameters: parameters(DelegateObject),
    });
  return list.map((d) =>
    defineTool({
      ...d,
      description:
        d.name === "delegate" && setup.options.pinWorkerEffort
          ? d.description + " Effort is pinned. Omit effort."
          : d.description,
      callers: d.name === "dispatch" ? ["tools"] : ["model"],
      replay: "safe",
      executionMode: ["report", "update", "finish"].includes(d.name) ? "sequential" : "parallel",
      execute(raw, api, context) {
        const work = Effect.gen(function* () {
          const call = yield* authorize(setup, api, context);
          return yield* invoke(call, setup, d.name, raw);
        }).pipe(
          Effect.catch((e) =>
            Effect.succeed(result({ ok: false, complete: false, errors: [e.message] })),
          ),
        );
        return run(work, { signal: context.abortSignal });
      },
      async cancel(raw, api, context) {
        void raw;
        if (d.name === "delegate" || d.name === "dispatch")
          await run(settle(setup.job, api, context).pipe(Effect.ignore));
      },
    }),
  );
}

const Rejected = S.fromJsonString(S.Struct({ errors: S.Array(S.String) }));
const Reported = S.Struct({ refs: S.Array(S.String) });
const Request = S.Struct({
  ...DelegateObject.fields,
  selection: S.optionalKey(S.Literals(["pending-semantic", "all-open"])),
  rows: S.optionalKey(S.NonEmptyArray(S.NonEmptyString)),
  partition: S.optionalKey(S.Literals(["claim", "auto"])),
  probes: S.optionalKey(S.Literal("start-required")),
  confirmation: S.optionalKey(S.Literal("on-proposal")),
});
type Request = typeof Request.Type;
type Invocation = { c: Call; setup: Setup };
const Groups = S.Array(S.NonEmptyArray(S.String));
const groups = Effect.fnUntraced(function* ({ c, input }: { c: Call; input: Request }) {
  const { rows, partition, claims } = input;
  if (rows?.some((row) => !c.job.plan.claims.some((rule) => rule.row === row)))
    return yield* problem("Unknown row");
  if (claims) return partition === "claim" ? claims.map((id) => [id]) : [claims];
  if (input.parts || input.proposal) return [[]];
  const plan = pendingGroups({ job: c.job, doc: c.doc, rows, partition });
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
type Dispatch = Invocation & {
  input: Request;
  notify: (id: string) => void;
  owners: Set<number>;
  errors: Set<string>;
};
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
  if (input.confirmation) {
    setup.confirmations.set(child.taskId, notify);
    const old = c.doc.batches.find((b) => b.task === child.taskId);
    if (old) for (const p of c.doc.proposals) if (old.reports.includes(p.decision)) notify(p.id);
  }
  const response = yield* durable(() => child.result(c.context)).pipe(
    Effect.ensuring(Effect.sync(() => setup.confirmations.delete(child.taskId))),
  );
  const rejected = S.decodeUnknownOption(Rejected)(response.structuredOutput);
  if (rejected._tag === "Some")
    for (const message of rejected.value.errors) parent.errors.add(message.slice(0, 256));
  else if (response.isError) parent.errors.add("Worker assignment failed");
});
const fanout = Effect.fnUntraced(function* ({ c, setup, input }: Invocation & { input: Request }) {
  const work = yield* groups({ c, input });
  const concurrency = setup.options.limits.maxConcurrency;
  const queue = yield* Queue.make<string, Cause.Done>();
  const seen = new Set<string>();
  const notify = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    Queue.offerUnsafe(queue, id);
  };
  const owners = new Set<number>();
  const errors = new Set<string>();
  const parent = { c, setup, input, notify, owners, errors };
  const slots = yield* Semaphore.make(concurrency);
  const scheduled = (task: Parameters<typeof launch>[0]) => launch(task).pipe(slots.withPermits(1));
  const workers = Effect.forEach(
    work,
    (claims, index) => scheduled({ parent, claims, key: "group-" + index }),
    { concurrency, discard: true },
  ).pipe(Effect.ensuring(Queue.end(queue)));
  const confirmations = Stream.fromQueue(queue).pipe(
    Stream.mapEffect(
      (proposal) =>
        scheduled({ parent: { ...parent, input: { proposal } }, claims: [], key: proposal }),
      { concurrency, unordered: true },
    ),
    Stream.runDrain,
  );
  const probes = input.probes ? startRequired({ c, receipts: setup.receipts }) : Effect.succeed([]);
  const [started] = yield* Effect.all([probes, workers, confirmations], {
    concurrency: "unbounded",
  });
  for (const entry of started)
    if (entry._tag === "Failure") errors.add(entry.failure.message.slice(0, 256));
  return yield* summary({ c, owners, errors, probes: started.length });
});
const summary = Effect.fnUntraced(function* ({
  c,
  owners,
  errors,
  probes,
}: {
  c: Call;
  owners: Set<number>;
  errors: Set<string>;
  probes: number;
}) {
  const saved = yield* durable(() => c.api.snapshot(document, c.context));
  const doc = yield* readState(saved?.state);
  const batches = doc.batches.filter((b) => owners.has(b.task));
  const reports = new Set(batches.flatMap((b) => b.reports));
  const decisions = doc.decisions.filter((d) => reports.has(d.id));
  const missing =
    owners.size - batches.length + batches.filter((b) => b.status === "expired").length;
  return result({
    ...actions(c.job, doc),
    complete: !missing && !errors.size,
    errors: [...errors].slice(0, 4),
    missing,
    batches: batches.length,
    probes,
    reports: decisions.slice(0, 64).map(({ id, outcome, part }) => ({
      id,
      outcome,
      claim: handle(c.job.plan.claims, part.claim),
    })),
    reportCount: decisions.length,
  });
});
const dispatch = Effect.fnUntraced(function* ({ c, setup, raw }: Invocation & { raw: unknown }) {
  const input = yield* decode(Request, raw);
  const { claims, parts, proposal, rows, selection, confirmation, partition, probes } = input;
  if (!rows && !selection && !confirmation && !partition && !probes)
    return yield* delegate(c, setup, raw);
  if ([claims, parts, proposal, rows ?? selection].filter(Boolean).length !== 1)
    return yield* problem("Choose claims, parts, proposal or a selection");
  if (input.effort && setup.options.pinWorkerEffort)
    return yield* problem("Worker effort is pinned. Omit effort.");
  return yield* fanout({ c, setup, input });
});
