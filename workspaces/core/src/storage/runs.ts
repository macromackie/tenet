import { Effect, Schema } from "effect";
import { strict as assert } from "node:assert";
import { Digest } from "../snapshot/index.ts";
import type { RunStoreShape } from "../check/index.ts";
import { fence, one, atomic, type Store } from "./sqlite.ts";
import { pack } from "./pack.ts";
import { get, put, pin } from "./objects.ts";
import { lookup, remember } from "./probes.ts";
import { publish } from "./publication.ts";
import { priorAudit, reader, priors } from "./history.ts";
import { acquire } from "./lease.ts";
import { collect } from "./retention.ts";
import { io } from "./errors.ts";
import type { Scanner } from "./entries.ts";
export function service(s: Store, scanner?: Scanner): RunStoreShape {
  const sources = new Map<Digest, Uint8Array>();
  return {
    ...reader(s, scanner),
    acquire: (id, fresh, timing) => acquire(s, id, fresh, timing),
    lookupProbe: (key) => io(() => lookup(s, key)).pipe(Effect.catch(() => Effect.succeed(null))),
    rememberProbe: (key, object) => io(() => remember(s, key, object)),
    get: (key) =>
      io(() => {
        const file = sources.get(key);
        return file ? new Uint8Array(file) : get(s, key);
      }),
    putSources: (files) =>
      io(() => {
        const digest = put(s, pack(files));
        for (const [id, data] of files) sources.set(id, data);
        return digest;
      }),
    put: (data) => io(() => put(s, data)),
    priorAudit: (match) => priorAudit(s, match, scanner),
    priors: (plan) => priors(s, plan),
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
    packet: packet(s),
    publish: (lease, value) =>
      io(() => {
        fence(s, lease);
        const { warning } = collect(s, 49);
        const report = value.report;
        if (warning)
          value = { ...value, report: { ...report, advisories: [...report.advisories, warning] } };
        return publish(s, lease, value);
      }),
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
