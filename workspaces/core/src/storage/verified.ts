import { strict as assert } from "node:assert";
import { Effect } from "effect";
import type { Digest } from "../snapshot/index.ts";
import type { Archive, ChecklistDoc, EntryLink, verifyInputs, records } from "../check/index.ts";
import { ObjectReader } from "./object-reader.ts";
import type { load } from "./report.ts";
import type { Store } from "./sqlite.ts";
import { io } from "./errors.ts";

export type Verification = {
  doc: ChecklistDoc;
  roots: ReturnType<typeof verifyInputs>["roots"];
  links: readonly EntryLink[];
  pi: string;
  sources: Map<Digest, Uint8Array>;
  receipts: Map<Digest, { object: Digest; receipt: typeof records.receipt.Type }>;
};

export function immutable<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}

export class Verified {
  readonly reader = new ObjectReader();
  readonly reports = new Map<string, ReturnType<typeof load>>();
  readonly proofs = new Map<Digest, Verification>();
  readonly archives = new WeakMap<Archive, Verification>();
  readonly receipts = new Map<Digest, typeof records.receipt.Type>();
  readonly registered = new Map<Digest, Digest>();
  readonly pins = new Map<string, string>();
  archiveLoads = 0;
  decodes = 0;
  originChecks = 0;
  packWrites = 0;
  fsyncs = 0;
  private remaining = 96 * 1024 ** 2;

  reserve(size: number) {
    if (size > this.remaining) return false;
    this.remaining -= size;
    return true;
  }

  release(s: Store) {
    for (const token of this.pins.values()) s.db.query("DELETE FROM pins WHERE token=?").run(token);
    this.pins.clear();
    if (s.verified === this) s.verified = null;
  }
}

export function beginCheck(s: Store) {
  return Effect.acquireRelease(
    io(() => {
      assert(!s.verified, "Concurrent use of check reader");
      s.verified = new Verified();
      return s.verified;
    }),
    (registry) => io(() => registry.release(s)).pipe(Effect.orDie),
  ).pipe(Effect.asVoid);
}
