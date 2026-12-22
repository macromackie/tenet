import { Context, Schema, type Effect } from "effect";
import { Digest } from "./digest.ts";
import type { SnapshotError } from "./errors.ts";

export const DerivedSummaryIdentity = Schema.Struct({
  schema: Schema.Literals(["tenet.syntax/1", "tenet.analysis/1", "tenet.installation/1"]),
  key: Digest,
  producer: Digest,
  extractor: Digest,
});
export type DerivedSummaryIdentity = typeof DerivedSummaryIdentity.Type;

// Consumers use Effect.serviceOption so a fresh check can omit persistent summaries.
export type DerivedSummaryStoreShape = {
  // Missing or unverified bindings are misses. A payload hash alone cannot establish the producer.
  observe?(family: string, outcome: string): void;
  read(
    identity: DerivedSummaryIdentity,
    corrupt?: () => void,
  ): Effect.Effect<Uint8Array | null, SnapshotError>;
  write?(identity: DerivedSummaryIdentity, bytes: Uint8Array): Effect.Effect<Digest, SnapshotError>;
  ingest?(key: Digest, compressed: Uint8Array): Effect.Effect<void, SnapshotError>;
};
export class DerivedSummaryStore extends Context.Service<
  DerivedSummaryStore,
  DerivedSummaryStoreShape
>()("tenet/snapshot/DerivedSummaryStore") {}
