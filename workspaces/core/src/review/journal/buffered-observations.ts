import { Deferred, Effect } from "effect";
import type { Tx } from "@earendil-works/pi-durable";
import {
  problem,
  type reduce,
  type ReviewJob,
  type CheckError,
  type Op,
} from "../../check/index.ts";
import type { Call } from "./protocol.ts";
import { durable } from "./review-errors.ts";

type Reduction = ReturnType<typeof reduce>;
export type Observation = { call: Call; op: Op };
type Results = Map<Observation, Reduction>;
type Group = { requests: Observation[]; done: Deferred.Deferred<Results, CheckError> };
const pending = new WeakMap<ReviewJob, Group>();

// The leading call owns Pi's commit. Check every other task's durable gate on the same writer line.
export async function active(tx: Tx, { call }: Observation) {
  const { api, context, batch, job } = call;
  const task = await tx.task(api.taskId);
  return (
    task?.conversationId === api.conversationId &&
    task.state.status === "running" &&
    !task.abortRequested &&
    !context.abortSignal?.aborted &&
    api.now() < (batch?.deadlineMs ?? job.lease.deadlineMs)
  );
}
type Flush = (tx: Tx, requests: readonly Observation[]) => Promise<Results>;
const commitGroup = Effect.fnUntraced(function* (leader: Call, group: Group, flush: Flush) {
  const { job, api, context } = leader;
  const seal = () => {
    if (pending.get(job) === group) pending.delete(job);
  };
  const stored = yield* Effect.exit(
    durable(() =>
      api.commit((tx) => {
        seal();
        return flush(tx, group.requests);
      }, context),
    ),
  );
  seal();
  yield* Deferred.done(group.done, stored);
});
export const buffered = Effect.fnUntraced(function* (call: Call, op: Op, flush: Flush) {
  const { job } = call;
  const done = yield* Deferred.make<Results, CheckError>();
  const group = pending.getOrInsert(job, { done, requests: [] });
  const request = { call, op };
  group.requests.push(request);
  if (group.requests.length >= 32) pending.delete(job);
  if (group.done === done) yield* commitGroup(call, group, flush);
  const results = yield* Deferred.await(group.done).pipe(
    Effect.catch((error) => {
      // A cancelled leader can lose admission before Pi invokes the callback.
      const leader = group.requests[0]?.call;
      if (
        call === leader ||
        !leader?.context.abortSignal?.aborted ||
        call.context.abortSignal?.aborted
      )
        return Effect.fail(error);
      return durable(() => call.api.commit((tx) => flush(tx, [request]), call.context));
    }),
  );
  const result = results.get(request);
  if (!result) return yield* problem("Inactive observation");
  return result;
}, Effect.uninterruptible);
