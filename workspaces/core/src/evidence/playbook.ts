import { Schema } from "effect";
import { Digest } from "../kernel/index.ts";
import { Text, Token } from "./decode.ts";

const entry = {
  clause: Text,
  paths: Schema.Array(Text),
  occurrences: Schema.Int.check(Schema.isGreaterThanOrEqualTo(2)),
  evidence: Schema.Array(Text).check(Schema.isMinLength(1), Schema.isUnique()),
  note: Text,
};
export const PlaybookEntry = Schema.Union([
  Schema.Struct({
    ...entry,
    kind: Schema.Literals(["recurring_violation", "resolution_gap"]),
    requirement: Digest,
    snapshot: Schema.optionalKey(Digest),
    baseSnapshot: Schema.optionalKey(Digest),
    policy: Schema.optionalKey(Digest),
  }),
  Schema.Struct({ ...entry, kind: Schema.Literal("timing"), requirement: Schema.Null }),
]);
export type PlaybookEntry = typeof PlaybookEntry.Type;

export const GraduationProposal = Schema.Struct({
  clause: Text,
  mechanism: Text,
  occurrences: Schema.Int.check(Schema.isGreaterThanOrEqualTo(3)),
  subjects: Schema.Array(Text).check(Schema.isMinLength(2), Schema.isUnique()),
  requirement: Digest,
  evidence: Schema.Array(Digest).check(Schema.isMinLength(1), Schema.isUnique()),
  proposal: Text,
});
export type GraduationProposal = typeof GraduationProposal.Type;

export const Playbook = Schema.Struct({
  generatedFromRuns: Schema.Array(Token).check(Schema.isUnique()),
  entries: Schema.Array(PlaybookEntry),
  graduations: Schema.optionalKey(Schema.Array(GraduationProposal)),
  tokens: Schema.Natural.check(Schema.isLessThanOrEqualTo(2000)),
});
export type Playbook = typeof Playbook.Type;
