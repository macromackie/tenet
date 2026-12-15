import { Schema } from "effect";
import { Tool, type Inventory } from "../contracts/index.ts";
import { Digest } from "../kernel/index.ts";

const Target = Schema.Struct({
  id: Digest,
  tool: Tool,
  target: Schema.String,
  workspace_root: Schema.String,
  executable: Schema.NullOr(Schema.String),
  linker: Schema.optionalKey(Schema.String),
  exit_code: Schema.NullOr(Schema.Int),
  reused: Schema.Boolean,
});
type Target = typeof Target.Type;

function counts(targets: readonly Target[]) {
  let launched = 0;
  let reused = 0;
  let failed = 0;
  for (const target of targets) {
    if (target.reused) reused++;
    else if (target.exit_code !== null) launched++;
    if (target.exit_code !== 0) failed++;
  }
  return { planned: targets.length, launched, reused, failed };
}

export const Native = Schema.Struct({
  planned: Schema.Natural,
  launched: Schema.Natural,
  reused: Schema.Natural,
  failed: Schema.Natural,
  targets: Schema.Array(Target),
}).check(
  Schema.makeFilter((value) => {
    const expected = counts(value.targets);
    return (
      expected.planned === value.planned &&
      expected.launched === value.launched &&
      expected.reused === value.reused &&
      expected.failed === value.failed
    );
  }),
);

export function matchesNative(
  native: typeof Native.Type,
  inventory: Inventory,
  rows: ReadonlyMap<string, { reused: boolean }>,
) {
  const targets = new Map(native.targets.map((t) => [t.id, t]));
  if (targets.size !== native.planned) return false;
  for (const { id, binding, target } of inventory.items) {
    if (binding.kind !== "native") continue;
    const item = targets.get(id);
    if (!item || item.tool !== binding.tool || item.target !== target) return false;
    if (item.reused !== rows.get(id)?.reused) return false;
    targets.delete(id);
  }
  return targets.size === 0;
}

export function nativeSummary(inventory: Inventory, completed?: ReadonlyMap<string, Target>) {
  if (!completed) return {};
  const targets: Target[] = [];
  for (const { id, binding, target } of inventory.items) {
    if (binding.kind !== "native") continue;
    targets.push(
      completed.get(id) ?? {
        id,
        tool: binding.tool,
        target,
        workspace_root: target,
        executable: null,
        exit_code: null,
        reused: false,
      },
    );
  }
  return { native: { ...counts(targets), targets } };
}
