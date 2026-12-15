import { Effect, Schema } from "effect";
import { decode, durable, invalid, reviewError, type ReviewError } from "./errors.ts";
import type { Config } from "./models.ts";
import type { Assignments } from "./tracing.ts";
import { isDeepStrictEqual } from "node:util";
import {
  defineDoc,
  type ToolExecutionApi,
  type Tx,
  type ConversationId,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import type * as C from "../contracts/index.ts";
import type * as E from "../evidence/index.ts";
import type { Tier } from "./protocol.ts";
import type { Budget } from "./budget.ts";
import { Investigation, type Side } from "./boundary.ts";
import { resolveChallenge, validateChallenge } from "./challenge.ts";
import { modelName, verifier } from "./models.ts";
import { materializeProof, type ProofContext } from "./proof.ts";
import { validateSubmission } from "./submit.ts";

const Encoded = Schema.fromJsonString(Schema.Json);
export type Role = "coordinator" | "reviewer" | "challenger";
type Id = C.Obligation["id"];
export type Child = {
  id: Id;
  role: Exclude<Role, "coordinator">;
  tier: Tier;
  task: number;
  conversation: ConversationId;
  submission?: number;
  answer?: number;
  done: boolean;
  raw?: string;
};
type History = {
  reads: { kind: string; side: Side; input: string; resultDigest: Id }[];
  gaps: string[];
};
type SessionState = {
  identity: string;
  run?: string;
  snapshot?: Id;
  root?: number;
  answer?: number;
  children: Child[];
  evidence: Record<string, History>;
  requested: Id[];
};

export const reviewDoc = defineDoc<SessionState>({
  kind: "tenet.review",
  version: 1,
  scope: "session",
  initial: () => ({ identity: "", children: [], evidence: {}, requested: [] }),
  checkpointWhen: (...args) => args[2].deltasSinceBase >= 32,
});

export const recordReads = Effect.fnUntraced(function* (tx: Tx, investigation: Investigation) {
  const doc = yield* durable(() => tx.doc(reviewDoc));
  const reads = yield* Effect.forEach(investigation.reads, (read) =>
    typeof read.input === "string"
      ? Effect.succeed({ ...read, input: read.input })
      : Effect.fail(invalid("Invalid dependency")),
  );
  doc.evidence[investigation.item.id] = { reads, gaps: [...investigation.gaps] };
});

export function assessed(proof: E.Proof): E.ObligationAssessment {
  const { id, failures } = proof.trace.value;
  return { id, outcome: failures.length ? "violated" : "holds", proof };
}

function reassess(context: ProofContext) {
  const previous = context.investigation;
  const next = new Investigation(previous.project, previous.item);
  next.wording.push(...previous.wording);
  next.reads.push(...previous.reads);
  for (const gap of previous.gaps) next.gaps.add(gap);
  context.investigation = next;
}

export class ReviewState {
  constructor(
    readonly options: Config,
    readonly assignments: Assignments,
    readonly budget: Budget,
    readonly work: Map<string, ProofContext>,
    readonly results: Map<string, E.ObligationAssessment>,
    private readonly publish: (result: E.ObligationAssessment) => Effect.Effect<void, ReviewError>,
  ) {}

  get(id: string) {
    const context = this.work.get(id);
    return context ? Effect.succeed(context) : Effect.fail(invalid("Unknown semantic obligation"));
  }

  status(id: string) {
    return Effect.map(this.get(id), ({ investigation }) => {
      const result = this.results.get(id);
      if (result) return result.outcome;
      const { review, challenge } = investigation.assessments();
      if (challenge?.status === "refuted") return "reassess";
      return review?.outcome ?? "open";
    });
  }

  restore(doc: SessionState) {
    return Effect.gen({ self: this }, function* () {
      for (const [id, history] of Object.entries(doc.evidence)) {
        const { investigation } = yield* this.get(id);
        investigation.reads.push(...history.reads);
        for (const gap of history.gaps) investigation.gaps.add(gap);
      }
      for (const child of doc.children) {
        if (!child.raw || this.results.has(child.id)) continue;
        const raw = yield* decode(Encoded, child.raw);
        const result = yield* this.evaluate(child, raw);
        if (result) yield* this.publish(result);
      }
    });
  }

  private evaluate(child: Child, raw: unknown) {
    return Effect.gen({ self: this }, function* () {
      const context = yield* this.get(child.id);
      const choice = this.options.tiers[child.tier];
      if (child.role === "reviewer" && (yield* this.status(child.id)) === "reassess")
        reassess(context);
      const { investigation } = context;
      const { item } = investigation;
      const assignment = { items: [item], model: modelName(choice) };
      if (child.role === "reviewer") {
        context.verifierConfig = verifier(this.options, choice, this.options.tiers.deep);
        const result = yield* validateSubmission(raw, assignment, investigation);
        if (result.outcome === "proposed") return null;
        if (result.outcome === "unverified") return result;
        return assessed(yield* materializeProof(item, result, context));
      }
      const proposal = investigation.assessments().review;
      if (proposal?.outcome !== "proposed") return yield* invalid("Missing proposal");
      const independent = yield* validateChallenge(raw, assignment, investigation);
      const decision = yield* resolveChallenge(proposal, independent);
      if (independent.status === "refuted") return null;
      if (decision.outcome === "unverified") return decision;
      return assessed(yield* materializeProof(item, decision, context));
    });
  }
  submit(child: Child, raw: unknown, api: ToolExecutionApi, context: Context) {
    return Effect.gen({ self: this }, function* () {
      if (child.raw !== undefined) {
        if (!isDeepStrictEqual(yield* decode(Encoded, child.raw), raw))
          return yield* invalid("Conflicting duplicate submission");
        return yield* this.status(child.id);
      }
      const encoded = yield* Schema.encodeEffect(Encoded)(yield* decode(Schema.Json, raw)).pipe(
        Effect.mapError(reviewError),
      );
      const result = yield* this.evaluate(child, raw);
      const { investigation } = yield* this.get(child.id);
      const commit = Effect.fnUntraced(function* (tx: Tx) {
        const doc = yield* durable(() => tx.doc(reviewDoc));
        const current = doc.children.find((c) => c.conversation === child.conversation);
        if (!current || current.done) return yield* invalid("Inactive assignment");
        current.raw = encoded;
        yield* recordReads(tx, investigation);
      });
      yield* durable(() => api.commit((tx) => Effect.runPromise(commit(tx)), context));
      if (result) yield* this.publish(result);
      return yield* this.status(child.id);
    });
  }
}
