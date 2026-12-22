import { Context, Effect } from "effect";
import { changed, invalid, type SandboxError } from "./errors.ts";
import { inventory, Fresh } from "./installation-inventory.ts";
import { destination, unchanged } from "./stamps.ts";

type PhysicalCheck = Effect.Effect<void, SandboxError>;
export type Checks = {
  discover: ReturnType<typeof inventory>;
  inventory: Set<PhysicalCheck>;
  stamps: Map<string, string>;
  directories: Map<string, PhysicalCheck>;
  resolutions: Map<string, string | null>;
};

export const InventoryChecks = Context.Reference<Checks | undefined>(
  "tenet/sandbox/InventoryChecks",
  {
    defaultValue: () => undefined,
  },
);

export const FrozenExecution = Context.Reference<boolean>("tenet/sandbox/FrozenExecution", {
  defaultValue: () => false,
});

// Only probes using isolated images and a mandatory publication fence can
// reuse the inventory generation. Standalone callers always recheck.
export function frozenExecution<A, E, R>(work: Effect.Effect<A, E, R>) {
  return Effect.provideService(work, FrozenExecution, true);
}

function checks(): Checks {
  return {
    discover: inventory(),
    inventory: new Set(),
    stamps: new Map(),
    directories: new Map(),
    resolutions: new Map(),
  };
}

export function batchInstallations<A, E, R>(work: Effect.Effect<A, E, R>) {
  return Effect.gen(function* () {
    const batch = checks();
    const result = yield* Effect.provideService(work, InventoryChecks, batch);
    for (const validate of batch.inventory) yield* validate;
    for (const verify of batch.directories.values()) yield* verify;
    yield* unchanged(batch.stamps);
    for (const [path, resolved] of batch.resolutions) {
      if ((yield* Effect.try({ try: () => destination(path), catch: invalid })) !== resolved)
        return yield* changed(path);
    }
    return result;
  });
}

export function inventoryBatch<A, E, R>(work: Effect.Effect<A, E, R>, fresh: boolean) {
  return batchInstallations(work).pipe(Effect.provideService(Fresh, fresh));
}
