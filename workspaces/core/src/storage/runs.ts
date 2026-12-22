import { Effect, Schema } from "effect";
import { strict as assert } from "node:assert";
import { Digest } from "../snapshot/index.ts";
import type { RunStore } from "../check/index.ts";
import { fence, one, atomic, type Store } from "./sqlite.ts";
import { pack } from "./pack.ts";
import { batch, flushObjects, get, put, putMany, pin } from "./objects.ts";
import type { summaries } from "./summaries.ts";
import { beginCheck } from "./verified.ts";
import { lookupProbes } from "./probe-batch.ts";
import { remember } from "./probes.ts";
import { publish } from "./publication.ts";
import { priorAudit, reader, priors, rechecks } from "./history.ts";
import { acquire } from "./lease.ts";
import { collect } from "./retention.ts";
import { io } from "./errors.ts";
import type { Scanner } from "./entries.ts";
type RunStoreShape = typeof RunStore.Service;
type SummaryCache = ReturnType<typeof summaries>;
export function service(store: Store, scanner?: Scanner, cache?: SummaryCache): RunStoreShape {
  const sources = new Map<Digest, Uint8Array>();
  return {
    ...reader({ store, scanner }),
    rechecks: (head) => rechecks({ store, head }),
    counters: () => {
      const registry = store.verified;
      assert(registry, "Expected an active check");
      const { archiveLoads, decodes, packWrites, originChecks, fsyncs, reader } = registry;
      const { objects, blake3Bytes } = reader;
      return {
        archiveLoads,
        decodes,
        packWrites,
        originChecks,
        fsyncs,
        objects,
        blake3Bytes,
        summaryHits: cache?.hits() ?? 0,
        summaryMisses: cache?.misses() ?? {},
      };
    },
    acquire: (id, fresh, timing) =>
      acquire(store, id, fresh, timing).pipe(
        Effect.tap((lease) =>
          !cache || "joined" in lease ? Effect.void : cache.flush(lease).pipe(Effect.ignore),
        ),
      ),
    beginCheck: () =>
      beginCheck(store).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            sources.clear();
            cache?.reset();
          }),
        ),
      ),
    verifiedProof: (archive) => store.verified?.archives.get(archive),
    verifiedReceipt: (object) => store.verified?.receipts.get(object),
    ...probeStorage(store),
    ...artifacts({ store, sources, scanner }),
    packet: packet(store),
    publish: publisher({ store, cache }),
  };
}
function probeStorage(store: Store): Pick<RunStoreShape, "lookupProbes" | "rememberProbes"> {
  return {
    lookupProbes: (keys) => lookupProbes(store, keys),
    rememberProbes: (bindings) =>
      io(() => {
        if (!bindings.length) return;
        flushObjects(store);
        remember({ store, bindings });
      }),
  };
}
function packet(store: Store): NonNullable<RunStoreShape["packet"]> {
  return (lease, value) =>
    io(() => {
      if (value) flushObjects(store);
      return atomic(store, () => {
        const id = fence(store, lease);
        if (value) {
          get({ store, id: value });
          store.db.query("UPDATE runs SET packet=coalesce(packet,?) WHERE id=?").run(value, id);
        }
        const saved =
          one(
            store,
            Schema.Struct({ packet: Schema.NullOr(Digest) }),
            "SELECT packet FROM runs WHERE id=?",
            id,
          )?.packet ?? null;
        assert(!value || saved === value, "Packet changed");
        return saved;
      });
    });
}

function artifacts({
  store,
  sources,
  scanner,
}: {
  store: Store;
  sources: Map<Digest, Uint8Array>;
  scanner?: Scanner | undefined;
}): Pick<
  RunStoreShape,
  "get" | "put" | "putMany" | "putSources" | "priorAudit" | "priors" | "stage"
> {
  return {
    get: (key) =>
      io(() => {
        const file = sources.get(key);
        return new Uint8Array(file ?? get({ store, id: key }));
      }),
    putSources: (files) =>
      io(() => {
        const digest = put({ store, data: pack(files) });
        if (store.verified) store.verified.packWrites++;
        for (const [id, data] of files) sources.set(id, data);
        return digest;
      }).pipe(Effect.withSpan("tenet.storage.packSources")),
    put: (data) => io(() => put({ store, data })),
    putMany: (items) => io(() => putMany({ store, items })),
    priorAudit: (match) => priorAudit({ store, match, scanner }),
    priors: (plan, previous) => priors({ store, plan, previous }),
    stage: (lease, objects) =>
      io(() =>
        batch({
          store,
          work: ({ put: save, run: id }) => {
            for (const digest of objects) {
              const file = sources.get(digest);
              if (file) assert.equal(save(file), digest);
              else {
                get({ store, id: digest });
                pin({ store, run: id, digest });
              }
            }
          },
          lease,
        }),
      ),
  };
}
function publisher({
  store,
  cache,
}: {
  store: Store;
  cache?: SummaryCache | undefined;
}): RunStoreShape["publish"] {
  return (lease, value) =>
    Effect.andThen(
      cache ? cache.flush(lease).pipe(Effect.ignore) : Effect.void,
      Effect.gen(function* () {
        const { warning } = yield* io(() => {
          fence(store, lease);
          store.verified?.unpin(store);
          return collect({ store, maxRuns: 49 });
        }).pipe(Effect.withSpan("tenet.storage.preparePublication"));
        const report = value.report;
        if (warning)
          value = {
            ...value,
            report: { ...report, advisories: [...report.advisories, warning] },
          };
        return yield* io(() => publish({ store, lease, value })).pipe(
          Effect.withSpan("tenet.storage.publishArchive"),
        );
      }),
    ).pipe(Effect.withSpan("tenet.storage.publish"));
}
