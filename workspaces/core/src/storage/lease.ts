import { Clock, Schema, Effect } from "effect";
import { hostname } from "node:os";
import { randomUUID } from "node:crypto";
import { strict as assert } from "node:assert";
import { Digest } from "../snapshot/index.ts";
import { type Lease, problem, type CheckReport, type CheckError } from "../check/index.ts";
import { atomic, one, type Store } from "./sqlite.ts";
import { ObjectLog } from "./objects.ts";
import { directory } from "./files.ts";
import { locations } from "./sessions.ts";
import { published } from "./report.ts";
import { verify } from "./manifest.ts";
import { recover } from "./recovery.ts";
import { io } from "./errors.ts";
const Writer = Schema.Struct({
  run: Schema.String,
  token: Schema.String,
  epoch: Schema.Natural,
  host: Schema.String,
  pid: Schema.Natural,
  identity: Digest,
  seq: Schema.Natural,
});
function writer(s: Store) {
  return one(
    s,
    Writer,
    "SELECT w.run,w.token,w.epoch,w.host,w.pid,r.identity,r.seq FROM writer w JOIN runs r ON w.run=r.id",
  );
}
function abandon(s: Store, id: string, token: string) {
  const deleted = s.db.query("DELETE FROM writer WHERE run=? AND token=?").run(id, token);
  if (deleted.changes)
    s.db.query("UPDATE runs SET state='abandoned' WHERE id=? AND state='running'").run(id);
}
function dead(w: typeof Writer.Type) {
  if (w.host !== hostname() || !w.pid) return Effect.succeed(false);
  return Effect.try({ try: () => process.kill(w.pid, 0), catch: (e) => e }).pipe(
    Effect.match({
      onSuccess: () => false,
      onFailure: (e) => e instanceof Error && "code" in e && e.code === "ESRCH",
    }),
  );
}
export const recovery = Effect.fn("tenet.storage.recover")(function* (s: Store) {
  const w = yield* io(() => writer(s));
  if (w && !(yield* dead(w))) return;
  return yield* io(() =>
    atomic(s, () => {
      const now = writer(s);
      if (now && now.token !== w?.token) return;
      if (now) abandon(s, now.run, now.token);
      return recover(s);
    }),
  );
});
export function latest(s: Store) {
  const item = one(
    s,
    Schema.Struct({ seq: Schema.Natural }),
    "SELECT seq FROM runs JOIN heads ON run=id WHERE name='latest' AND state='published'",
  );
  return item ? "R" + item.seq : null;
}
const Row = Schema.Struct({
  id: Schema.String,
  seq: Schema.Natural,
  started: Schema.Natural,
  deadline: Schema.Natural,
  previous: Schema.NullOr(Schema.String),
  epoch: Schema.Natural,
});
type Timing = Pick<Lease, "startedMs" | "deadlineMs">;
function reserve(s: Store, identity: Digest, fresh: boolean, timing: Timing): Lease {
  const previous = latest(s);
  const old = fresh
    ? null
    : one(
        s,
        Row,
        "SELECT * FROM runs WHERE identity=? AND state='abandoned' AND previous IS ? ORDER BY seq DESC LIMIT 1",
        identity,
        previous,
      );
  const startedMs = old?.started ?? timing.startedMs,
    deadlineMs = old?.deadline ?? timing.deadlineMs;
  const id = old ? old.id : randomUUID(),
    token = randomUUID();
  const epoch =
    (one(s, Schema.Struct({ n: Schema.Natural }), "SELECT coalesce(max(epoch),0) n FROM runs")?.n ??
      0) + 1;
  if (old) s.db.query("UPDATE runs SET state='running',epoch=? WHERE id=?").run(epoch, id);
  else
    s.db
      .query(
        "INSERT INTO runs(id,identity,previous,started,deadline,state,epoch) VALUES(?,?,?,?,?,'running',?)",
      )
      .run(id, identity, previous, startedMs, deadlineMs, epoch);
  const row = one(s, Row, "SELECT * FROM runs WHERE id=?", id);
  assert(row);
  const active = directory(locations(s, id).active, !old);
  s.db
    .query("INSERT INTO writer VALUES(1,?,?,?,?,?,?)")
    .run(id, token, hostname(), process.pid, epoch, Date.now());
  return {
    id,
    run: "R" + row.seq,
    identity,
    token,
    previous,
    epoch,
    directory: active,
    resumed: !!old,
    startedMs,
    deadlineMs,
  };
}
type Reservation = Lease | { joined: CheckReport };
function claim(s: Store, identity: Digest, fresh: boolean, timing: Timing, waiting: number | null) {
  return atomic(s, () => {
    if (
      waiting &&
      s.db.query("SELECT id FROM runs WHERE seq=? AND state='published'").get(waiting)
    ) {
      const data = published({ store: s, run: "R" + waiting });
      verify({ store: s, dir: data.dir, data });
      return { joined: data.report };
    }
    const w = writer(s);
    if (w) return w.identity === identity ? w.seq : "busy";
    if (s.db.query("SELECT run FROM pending").get()) return "retry";
    return reserve(s, identity, fresh, timing);
  });
}
function valid({ startedMs, deadlineMs }: Timing) {
  return (
    Number.isSafeInteger(startedMs) &&
    startedMs >= 0 &&
    Number.isSafeInteger(deadlineMs) &&
    deadlineMs >= startedMs
  );
}
export const acquire = Effect.fn("tenet.storage.acquire")(function* (
  s: Store,
  identity: Digest,
  fresh: boolean,
  timing: Timing,
): Effect.fn.Return<Reservation, CheckError, import("effect").Scope.Scope> {
  if (!valid(timing) || s.lease) return yield* problem("Invalid lease request");
  let waiting: number | null = null;
  for (;;) {
    yield* recovery(s);
    const result = yield* Effect.uninterruptible(
      Effect.gen(function* () {
        const step = yield* io(() => claim(s, identity, fresh, timing, waiting));
        if (typeof step !== "object" || !("token" in step)) return step;
        return yield* Effect.acquireRelease(Effect.succeed(step), (r) =>
          io(() => {
            if (typeof r === "object" && "token" in r) {
              if (s.lease?.token === r.token) {
                s.log?.close();
                delete s.log;
                s.lease = null;
              }
              atomic(s, () => abandon(s, r.id, r.token));
            }
          }).pipe(Effect.orDie),
        );
      }),
    );
    if (result === "busy") return yield* problem("Repository writer is busy", "busy");
    if (typeof result === "object") {
      if ("token" in result) {
        s.lease = result;
        const log = new ObjectLog(result.directory + ".objects.log");
        s.log = log;
        if (result.resumed) yield* io(() => log.replay());
      }
      return result;
    }
    if (typeof result === "number") waiting = result;
    const remaining = timing.deadlineMs - (yield* Clock.currentTimeMillis);
    if (remaining <= 0)
      return yield* problem("Deadline waiting for the repository writer", "deadline");
    yield* Effect.sleep(Math.min(remaining, 50));
  }
});
