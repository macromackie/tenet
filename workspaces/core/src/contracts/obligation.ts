import { Schema } from "effect";
import { RatchetContext } from "./ratchet.ts";
import { Digest } from "../kernel/index.ts";
import { Tool } from "./policy.ts";
import { Argv, ClauseId, Text } from "./validate.ts";

export const Scope = Schema.Union([
  Schema.Literals(["all", "changed"]),
  Schema.NonEmptyArray(Text),
]);
export type Scope = typeof Scope.Type;
export const Mode = Schema.Literals(["full", "mechanical", "reshape"]);
export type Mode = typeof Mode.Type;
export const Binding = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("semantic") }),
  Schema.Struct({ kind: Schema.Literal("declared"), command: Argv }),
  Schema.Struct({ kind: Schema.Literal("embedded"), rule: Text }),
  Schema.Struct({ kind: Schema.Literal("native"), tool: Tool }),
]);
export type Binding = typeof Binding.Type;
export const Cell = Schema.Literals(["base/base", "base/head", "head/base", "head/head"]);
export type Cell = typeof Cell.Type;
export const Side = Schema.Literals(["head", "base", "comparison"]);
export type Side = typeof Side.Type;

export function comparisonSide({ cell, scope }: Pick<Obligation, "cell" | "scope">): Side {
  if (["policy", "comparison", "roles", "scope-loss"].includes(scope)) return "comparison";
  if (cell === "head/head") return "head";
  return cell === "base/base" ? "base" : "comparison";
}

const Claim = Schema.Struct({
  cell: Cell,
  id: Digest,
  clause: Text,
  subject: Text,
  scope: Text,
  requirement: Digest,
  target: Text,
  binding: Binding,
  ratchet: Schema.optionalKey(RatchetContext),
  measurementGap: Schema.optionalKey(Text),
});
export const Obligation = Schema.Struct({
  ...Claim.fields,
  scopeLoss: Schema.optionalKey(
    Schema.Struct({
      clauses: Schema.NonEmptyArray(ClauseId),
      unresolved: Schema.Array(ClauseId),
      owners: Schema.Array(Text),
      candidates: Schema.Array(Text),
      missing: Schema.Struct({ count: Schema.Natural, sample: Schema.Array(Text), id: Digest }),
    }),
  ),
  priorCeilings: Schema.optionalKey(Schema.Array(Claim)),
});
export type Obligation = typeof Obligation.Type & { readonly side?: Side };

// A seal already binds cell and scope. Keep this derived label out of proof identity
// and the strict manifest format used by independent readers.
export function withSide(item: Obligation): Obligation {
  return Object.defineProperty(item, "side", { value: comparisonSide(item) });
}
