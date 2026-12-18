import { Effect, Schema } from "effect";
import { strict as assert } from "node:assert";
import { Digest } from "../snapshot/index.ts";
import type { RunStore } from "../check/index.ts";
import { fence, one, atomic, type Store } from "./sqlite.ts";
import { pack } from "./pack.ts";
import { get, put, pin } from "./objects.ts";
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
export function service(s: Store, scanner?: Scanner, cache?: SummaryCache): RunStoreShape {
  const sources = new Map<Digest, Uint8Array>();
  return {
    ...reader(s, scanner),
    rechecks: (head) => rechecks({ s, head }),
    counters: () => {
      const registry = s.verified;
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
      acquire(s, id, fresh, timing).pipe(
        Effect.tap((lease) =>
          !cache || "joined" in lease ? Effect.void : cache.flush(lease).pipe(Effect.ignore),
        ),
      ),
    beginCheck: () =>
      beginCheck(s).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            sources.clear();
            cache?.reset();
          }),
        ),
      ),
    verifiedProof: (archive) => s.verified?.archives.get(archive),
    verifiedReceipt: (object) => s.verified?.receipts.get(object),
    lookupProbes: (keys) => lookupProbes(s, keys),
    lookupProbe: (key) =>
      lookupProbes(s, [key]).pipe(Effect.map((result) => result.get(key) ?? null)),
    rememberProbe: (key, object) => io(() => remember(s, [{ target: key, object }])),
    rememberProbes: (bindings) => io(() => remember(s, bindings)),
    ...artifacts(s, sources, scanner),
    packet: packet(s),
    publish: publisher(s, cache),
  };
}
function packet(s: Store): NonNullable<RunStoreShape["packet"]> {
  return (lease, value) =>
    io(() =>
      atomic(s, () => {
        const id = fence(s, lease);
        if (value) {
          get(s, value);
          s.db.query("UPDATE runs SET packet=coalesce(packet,?) WHERE id=?").run(value, id);
        }
        const saved =
          one(
            s,
            Schema.Struct({ packet: Schema.NullOr(Digest) }),
            "SELECT packet FROM runs WHERE id=?",
            id,
          )?.packet ?? null;
        assert(!value || saved === value, "Packet changed");
        return saved;
      }),
    );
}

function artifacts(
  s: Store,
  sources: Map<Digest, Uint8Array>,
  scanner?: Scanner,
): Pick<RunStoreShape, "get" | "put" | "putSources" | "priorAudit" | "priors" | "stage"> {
  return {
    get: (key) =>
      io(() => {
        const file = sources.get(key);
        return new Uint8Array(file ?? get(s, key));
      }),
    putSources: (files) =>
      io(() => {
        const digest = put(s, pack(files));
        if (s.verified) s.verified.packWrites++;
        for (const [id, data] of files) sources.set(id, data);
        return digest;
      }).pipe(Effect.withSpan("tenet.storage.packSources")),
    put: (data) => io(() => put(s, data)),
    priorAudit: (match) => priorAudit(s, match, scanner),
    priors: (plan, previous) => priors(s, plan, previous),
    stage: (lease, objects) =>
      io(() =>
        atomic(s, () => {
          const id = fence(s, lease);
          for (const digest of objects) {
            const file = sources.get(digest);
            if (file) assert.equal(put(s, file), digest);
            else get(s, digest);
            pin(s, id, digest);
          }
        }),
      ),
  };
}
function publisher(s: Store, cache?: SummaryCache): RunStoreShape["publish"] {
  return (lease, value) =>
    Effect.andThen(
      cache ? cache.flush(lease).pipe(Effect.ignore) : Effect.void,
      Effect.gen(function* () {
        const { warning } = yield* io(() => {
          fence(s, lease);
          s.verified?.reader.fence();
          s.verified?.release(s);
          return collect(s, 49);
        }).pipe(Effect.withSpan("tenet.storage.preparePublication"));
        const report = value.report;
        if (warning)
          value = {
            ...value,
            report: { ...report, advisories: [...report.advisories, warning] },
          };
        return yield* io(() => publish(s, lease, value)).pipe(
          Effect.withSpan("tenet.storage.publishArchive"),
        );
      }),
    ).pipe(Effect.withSpan("tenet.storage.publish"));
}
