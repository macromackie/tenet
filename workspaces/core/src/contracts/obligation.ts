import { Schema } from "effect";
import { Digest } from "../kernel/index.ts";
import { Tool } from "./policy.ts";
import { Argv, Text } from "./validate.ts";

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
export const Obligation = Schema.Struct({
  cell: Cell,
  id: Digest,
  clause: Text,
  subject: Text,
  scope: Text,
  requirement: Digest,
  target: Text,
  binding: Binding,
});
export type Obligation = typeof Obligation.Type;
