import { Digest } from "../../snapshot/index.ts";
import { Location } from "../../tools/index.ts";
import { CriterionId, text } from "./criteria.ts";
import { RubricEvidenceRole } from "./rubric-audit.ts";
import { Schema } from "effect";
import { Answer, type Committed } from "./assessment.ts";
import { independent, placeholder } from "./rubric-explanation.ts";
import { splitQuotes, groundedProse } from "./rubric-witness.ts";

export const excerptLimit = 1536;
const excerpt = Schema.Struct({
  ref: Digest,
  role: Schema.optionalKey(RubricEvidenceRole),
  location: Location,
  source: Digest,
  quote: text.check(Schema.isMaxLength(excerptLimit)),
});
const bounded = Schema.Array(text).check(Schema.isMaxLength(16), Schema.isUnique());
const schema = Schema.Struct({
  schema: Schema.Literal("tenet.rubric-evidence/1"),
  criterion: CriterionId,
  subject: text,
  rubric: Digest,
  snapshot: Digest,
  question: text,
  evidence: text,
  facts: bounded,
  counterevidence: bounded,
  excerpts: Schema.Array(excerpt).check(Schema.isMaxLength(8)),
  withheld: Schema.Natural,
  omissions: Schema.optionalKey(
    Schema.Struct({
      unavailable: Schema.Natural,
      sensitive: Schema.Natural,
      duplicate: Schema.Natural,
      capacity: Schema.Natural,
    }),
  ),
}).check(
  Schema.makeFilter((p) => new Set(p.excerpts.map((e) => e.ref)).size === p.excerpts.length),
);
export type Packet = typeof schema.Type;
export const Packet = Object.assign(schema, { missing, supports, qualify, reject });

export const counterpart: Record<CriterionId, RubricEvidenceRole> = {
  "decision-owner": "consumer",
  "capability-boundary": "consumer",
  "lifecycle-owner": "production",
  "durable-test": "test",
  "test-resilience": "production",
  "policy-relevance": "production",
  "automation-purpose": "consumer",
  "extension-locality": "consumer",
};

function missing(p: Packet, items = p.excerpts) {
  const roles = new Set(items.map((e) => e.role));
  return ["subject" as const, counterpart[p.criterion]].filter((role) => !roles.has(role));
}

type Vote = Extract<Answer, { kind: "judgment" }>;
type Rejection = NonNullable<typeof Committed.Type.rejection>;

function explanation(
  criterion: CriterionId,
  cited: Packet["excerpts"],
  vote: Vote,
): Rejection | undefined {
  const reason = splitQuotes(vote.reason);
  const example = splitQuotes(vote.counterexample);
  if (!reason || !example) return "unmatched-quote";
  for (const quote of [...reason.quotes, ...example.quotes]) {
    if (!cited.some((e) => e.quote.includes(quote))) return "unmatched-quote";
  }
  const sources = (role: RubricEvidenceRole) =>
    cited.filter((e) => e.role === role).map((e) => e.quote);
  const why = groundedProse(reason, sources("subject"), criterion === "policy-relevance");
  const effect = groundedProse(example, sources(counterpart[criterion]));
  if (!why || !effect || !independent(why, effect)) return "ungrounded-explanation";
  return undefined;
}

function invalid(answer: Answer): Rejection {
  if (!Schema.is(Answer.shape)(answer)) return "unsupported-answer";
  if (answer.kind === "gap") return "unsupported-answer";
  const { reason, counterexample, refs } = answer;
  if (placeholder(reason, refs) || placeholder(counterexample, refs)) return "placeholder-text";
  return "unsupported-answer";
}

function rejection(packet: Packet, answer: Answer): Rejection | undefined {
  if (!Schema.is(Answer)(answer)) return invalid(answer);
  if (answer.kind === "gap") return undefined;
  const { refs } = answer;
  const cited = packet.excerpts.filter((e) => refs.includes(e.ref));
  if (cited.length !== refs.length) return "unknown-reference";
  if (cited.every((e) => e.role === "peer")) return "peer-only-evidence";
  if (missing(packet, cited).length) return "missing-evidence";
  return explanation(packet.criterion, cited, answer);
}

function supports(packet: Packet, answer: Answer) {
  return rejection(packet, answer) === undefined;
}

function reject(rejection: Rejection) {
  const answer: Answer = { kind: "gap", reason: "Invalid or unsupported rubric answer" };
  return { answer, rejection };
}

function qualify(packet: Packet, answer: Answer) {
  const failure = rejection(packet, answer);
  return failure ? reject(failure) : { answer };
}
