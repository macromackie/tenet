import { withAbortSignal } from "@earendil-works/chord/context";
import {
  ROOT_CONVERSATION_ID,
  type Harness,
  type TaskId,
  type Tx,
} from "@earendil-works/pi-durable";
import { Effect, Schema as S } from "effect";
import {
  RubricPacket as Packet,
  type RubricReason,
  decode,
  Judgment,
  parse,
  problem,
  RubricTask,
  validateSpan,
  type CheckError,
  type ReviewJob,
} from "../check/index.ts";
import { Digest, fingerprint, hashBytes } from "../snapshot/index.ts";
import { charges } from "./charges.ts";
import { ledger } from "./ledger.ts";
import { spendAttributes } from "./metrics.ts";
import { lines } from "./ranges.ts";
import { ctx } from "./harness.ts";
import { access, providerReason, activate, prepare, type Catalog } from "./models.ts";
import { durable, redact } from "./errors.ts";
import { snapshot } from "./document.ts";
import type { ReviewOptions, ReviewProvider } from "./provider.ts";
import type { Budget } from "./budget.ts";
import { Input, kind, settlement, type rubricTask } from "./rubric-task.ts";

type Runtime = Catalog & {
  h: Harness;
  task: ReturnType<typeof rubricTask>;
  options: ReviewOptions;
  source: ReviewProvider;
  budget: Budget;
};
type Input = typeof Input.Type;
function expected(task: RubricTask, packet: Packet, snapshot: Digest) {
  const { id, ...descriptor } = task;
  return (
    fingerprint(descriptor) === id &&
    task.subject === packet.subject &&
    task.criterion === packet.criterion &&
    packet.snapshot === snapshot &&
    fingerprint(packet) === task.packet
  );
}

const supported = Effect.fnUntraced(function* (job: ReviewJob, entry: Packet["excerpts"][number]) {
  const { source, location, quote, ref } = entry;
  const snapshot = job.project.head.snapshot;
  const file = snapshot.file(location.path);
  if (!file || file.mode === "symlink" || file.hash !== source) return false;
  if (ref !== fingerprint([source, location, quote])) return false;
  const raw = yield* snapshot
    .bytes(source)
    .pipe(Effect.mapError(() => problem("Missing frozen source")));
  if (hashBytes(raw) !== source || !validateSpan(raw, location, quote)) return false;
  const { unsafe } = lines(new TextDecoder("utf8", { ignoreBOM: true }).decode(raw));
  for (let line = location.line; line <= location.endLine; line++)
    if (unsafe.has(line)) return false;
  return !!quote.trim();
});

const material = Effect.fnUntraced(function* (job: ReviewJob, task: RubricTask) {
  const raw = yield* job.store.get(task.packet);
  if (hashBytes(raw) !== task.packet) return yield* problem("Invalid rubric packet");
  if (raw.length > 131072) return null;
  const packet = yield* parse(Packet, raw);
  if (!expected(task, packet, job.project.head.snapshot.id))
    return yield* problem("Rubric assignment mismatch");
  const content = new TextDecoder().decode(raw);
  if (Packet.missing(packet).length || redact(content) !== content) return null;
  for (const entry of packet.excerpts) if (!(yield* supported(job, entry))) return null;
  return yield* decode(Input, { task, content });
});

function unique(tasks: readonly RubricTask[]) {
  const assigned = new Map<string, Digest>();
  const tiers = new Set<string>();
  for (const t of tasks) {
    const key = t.criterion + "/" + t.tier;
    if (tiers.has(key) || (assigned.get(t.criterion) ?? t.packet) !== t.packet) return false;
    assigned.set(t.criterion, t.packet);
    tiers.add(key);
  }
  return true;
}

async function existing(tx: Tx) {
  const page = await tx.scanTasks({ kind }, 17);
  if (page.next || page.items.length > 16) return null;
  const found = new Map<Digest, { id: TaskId; input: Input }>();
  for (const record of page.items) {
    if (record.owner || record.background || record.conversationId !== ROOT_CONVERSATION_ID)
      return null;
    const input = record.input;
    if (!S.is(Input)(input) || found.has(input.task.id)) return null;
    found.set(input.task.id, { id: record.id, input });
  }
  return found;
}

function spawn(r: Runtime, input: Input, capacity: number, provider: string) {
  return durable(() =>
    r.h.commit(async (tx) => {
      const saved = await existing(tx);
      if (!saved) return null;
      const old = saved.get(input.task.id);
      if (old) return fingerprint(old.input) === fingerprint(input) ? old.id : null;
      if (saved.size >= capacity || access(r.models).blocked.has(provider)) return null;
      return tx.createTask(r.task, input, {
        conversationId: ROOT_CONVERSATION_ID,
        ownership: { kind: "conversation" },
        background: false,
      });
    }, ctx),
  );
}

async function verify(tx: Tx, id: TaskId, input: Input, judgment: Judgment) {
  const owned = (await tx.scanConversations({ ownerTaskId: id }, 2)).items;
  const child = owned[0]?.id;
  if (owned.length !== 1 || child === undefined) return false;
  const sub = await tx.submissionByRequest(child, "tenet-rubric-" + input.task.id);
  if (!sub) return false;
  const state = { phase: "settle" as const, child, submission: sub.id };
  const checked = await settlement(tx, id, input, state);
  return (
    checked.outcome.status === "completed" &&
    fingerprint(checked.outcome.result) === fingerprint(judgment)
  );
}

const join = Effect.fn("tenet.review.rubric.join")(function* (
  h: Harness,
  input: Input,
  id: TaskId,
) {
  const task = yield* durable((signal) => h.waitForTask(id, withAbortSignal(signal, ctx)));
  const outcome = task.state.outcome;
  if (outcome.status === "aborted") return yield* problem("Assessment cancelled", "cancelled");
  if (outcome.status !== "completed") return yield* problem("Rubric task failed", "journal");
  if (outcome.result === null) return null;
  const judgment = yield* decode(Judgment, outcome.result);
  if (!(yield* durable(() => h.commit((tx) => verify(tx, id, input, judgment), ctx))))
    return yield* problem("Invalid committed rubric answer", "journal");
  return judgment;
});

function advisory(error: CheckError) {
  if (["budget", "provider", "deadline"].includes(error.code)) return Effect.succeed(null);
  return Effect.fail(error);
}

const run = Effect.fnUntraced(function* (
  r: Runtime,
  inputs: Input[],
  capacity: number,
  results: Map<Digest, Judgment>,
) {
  const gate = access(r.models);
  const concurrency = Math.min(r.options.limits.maxConcurrency, 4);
  const collect = (input: Input, id: TaskId) =>
    join(r.h, input, id).pipe(
      Effect.map((j) => {
        if (j) results.set(j.task, j);
      }),
    );
  const saved = yield* durable(() => r.h.commit(existing, ctx));
  if (!saved || saved.size > capacity) return yield* problem("Invalid rubric journal");
  const pending = new Map(inputs.map((input) => [input.task.id, input]));
  const restored = [];
  for (const [id, entry] of saved) {
    const request = pending.get(id);
    if (!request || fingerprint(request) !== fingerprint(entry.input))
      return yield* problem("Changed rubric task");
    restored.push(entry);
    pending.delete(id);
  }
  yield* Effect.forEach(restored, (e) => collect(e.input, e.id), { concurrency, discard: true });
  const fresh = [...pending.values()].slice(0, capacity - saved.size);
  yield* Effect.forEach(
    fresh,
    (input) =>
      Effect.gen(function* () {
        const choice = input.task.tier === "fast" ? r.options.fast : r.options.coordinator;
        if (gate.blocked.has(choice.provider)) return;
        yield* activate(r.models, choice, "rubric");
        if (gate.blocked.has(choice.provider)) return;
        if (r.budget.stopped || Date.now() >= r.budget.deadline) return null;
        const id = yield* spawn(r, input, capacity, choice.provider);
        if (!id && gate.blocked.has(choice.provider)) return;
        if (!id) return yield* problem("Invalid rubric admission", "journal");
        return yield* collect(input, id);
      }).pipe(
        Effect.tapError((e) =>
          Effect.sync(() => gate.errors.set(input.task.id, providerReason(e.message))),
        ),
        Effect.catch(advisory),
      ),
    { concurrency, discard: true },
  );
});

function enabled(r: Runtime, job: ReviewJob) {
  return job.plan.scope === "all" && r.options.authorized && !r.budget.stopped;
}
export const assess = Effect.fn("tenet.review.assess")(function* (
  r: Runtime,
  job: ReviewJob,
  raw: readonly RubricTask[],
) {
  if (!raw.length || !enabled(r, job)) return [];
  // A failed coordinator must not block an independently credentialed judge.
  if (r.budget.failure?.code === "provider") delete r.budget.failure;
  const tasks = yield* decode(S.Array(RubricTask).check(S.isMaxLength(16)), raw);
  if (!unique(tasks)) return yield* problem("Duplicated or inconsistent rubric tasks");
  const doc = yield* snapshot(r.h);
  const { maxSpawns } = r.options.limits;
  const results = new Map<Digest, Judgment>();
  const capacity = Math.min(16, maxSpawns - doc.batches.length);
  if (capacity <= 0 || doc.phase === "closed") return yield* outcomes(r, tasks, results);
  const work = Effect.gen(function* () {
    const inputs: Input[] = [];
    for (const task of tasks) {
      const input = yield* material(job, task);
      if (input) inputs.push(input);
      else access(r.models).errors.set(task.id, "missing-evidence");
    }
    if (!inputs.length) return;
    const choice = r.options.coordinator;
    if (!r.models.getModel(choice.provider, choice.modelId))
      yield* prepare(r, r.options, r.source, r.budget).pipe(Effect.catch(advisory));
    yield* durable(() => r.h.root(ctx));
    yield* run(r, inputs, capacity, results);
  });
  yield* work.pipe(
    Effect.timeoutOrElse({
      duration: Math.max(0, r.budget.deadline - Date.now()),
      orElse: () => Effect.void,
    }),
    Effect.catch(advisory),
  );
  if (r.budget.failure?.code === "journal") return yield* r.budget.failure;
  return yield* outcomes(r, tasks, results);
});

const outcomes = Effect.fnUntraced(function* (
  r: Runtime,
  tasks: readonly RubricTask[],
  results: Map<Digest, Judgment>,
) {
  const book = yield* durable(() => r.h.snapshot(ledger, ctx));
  const gate = access(r.models);
  if (book) yield* Effect.annotateCurrentSpan(spendAttributes(charges(book)));
  return tasks.map((task): Judgment => {
    const choice = task.tier === "fast" ? r.options.fast : r.options.coordinator;
    const request = Object.values(book?.requests ?? {}).find(
      (ticket) => ticket.role === "rubric" && r.assignments.lookup(ticket.session).id === task.id,
    );
    const usage = request
      ? {
          spend: charges({
            deadline: r.budget.deadline,
            compactions: 0,
            requests: { [request.id]: request },
          }),
        }
      : {};
    const vote = results.get(task.id);
    if (vote) return { ...vote, ...usage };
    const fallback: RubricReason =
      Date.now() >= r.budget.deadline ? "deadline" : request ? "network" : "budget";
    const reason = gate.errors.get(task.id) ?? gate.blocked.get(choice.provider) ?? fallback;
    return { task: task.id, reason, ...usage };
  });
});
