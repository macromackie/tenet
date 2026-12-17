import { Schema, type Effect } from "effect";
import { Digest } from "../snapshot/index.ts";
import type { ProbeState, Settled } from "./receipt.ts";
export { ProbeState, type ProbeStore, type Settled } from "./receipt.ts";
import type { ToolsError } from "./errors.ts";

const ids = Schema.Array(Schema.NonEmptyString).check(Schema.isUnique());
export const ProbeTarget = Schema.Struct({
  id: Digest,
  key: Digest,
  tool: Schema.NonEmptyString,
  targets: ids,
  required: Schema.Boolean,
  dependsOn: Schema.Array(Digest).check(Schema.isUnique()),
});
export type ProbeTarget = typeof ProbeTarget.Type;
export const Consumer = Schema.Struct({
  claim: Digest,
  target: Digest,
  subjects: ids,
  use: Schema.Literals(["predicate", "required", "context"]),
});
export type Consumer = typeof Consumer.Type;
export const Menu = Schema.Struct({
  targets: Schema.Array(ProbeTarget),
  consumers: Schema.Array(Consumer),
  digest: Digest,
});
export type Menu = typeof Menu.Type;
export type Probes = {
  readonly menu: Menu;
  reason?(id: Digest): string | undefined;
  validate?(): Effect.Effect<void, ToolsError>;
  fence?(targets: readonly Digest[]): Effect.Effect<void, ToolsError>;
  peek(id: Digest): Effect.Effect<ProbeState, ToolsError>;
  start(id: Digest): Effect.Effect<ProbeState, ToolsError>;
  await(id: Digest): Effect.Effect<Settled, ToolsError>;
  drain(): Effect.Effect<void, ToolsError>;
};
