import { ProviderDoc, type Tx, type ConversationId } from "@earendil-works/pi-durable";
import { Effect, Metric } from "effect";
import { durable } from "./errors.ts";

export type Role = "coordinator" | "reviewer" | "challenger";

export type Assignment = { role: Role | "ask" | "rubric"; id: string };
export class Assignments {
  private readonly sessions = new Map<string, Assignment>();
  constructor(readonly fallback: Assignment) {}
  bind(tx: Tx, conversation: ConversationId, assignment: Assignment) {
    return Effect.map(
      durable(() => tx.doc(ProviderDoc, conversation)),
      (doc) => {
        this.sessions.set(doc.sessionId, assignment);
      },
    );
  }
  lookup(session?: string) {
    return this.sessions.get(session ?? "") ?? this.fallback;
  }
}

function attributes({ role, id }: Assignment, model: string, effort: string) {
  return Effect.annotateCurrentSpan({ model, effort, role, "obligation.id": id, cost_usd: 0 });
}

const spend = Metric.counter("tenet.review.cost_usd");
export const response = Effect.fnUntraced(function* (message: {
  responseId?: string;
  usage?: { cost: { total: number } };
}) {
  const cost = message.usage?.cost.total ?? 0;
  yield* Effect.annotateCurrentSpan("cost_usd", cost);
  if (message.responseId)
    yield* Effect.annotateCurrentSpan({
      responseId: message.responseId,
      generation_id: message.responseId,
    });
  yield* Metric.update(spend, cost);
});

const spans = {
  rubric: Effect.fn("tenet.review.rubric"),
  coordinator: Effect.fn("tenet.review.coordinator"),
  reviewer: Effect.fn("tenet.review.review"),
  challenger: Effect.fn("tenet.review.challenge"),
  ask: Effect.fn("tenet.review.ask"),
};
export function traceCall<A, E>(
  assignment: Assignment,
  model: string,
  effort: string,
  call: Effect.Effect<A, E>,
) {
  return spans[assignment.role](function* () {
    yield* attributes(assignment, model, effort);
    return yield* call;
  })();
}
