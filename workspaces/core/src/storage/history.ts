import { randomUUID } from "node:crypto";
import { strict as assert } from "node:assert";
import { Effect, Schema } from "effect";
import {
  type Archive,
  MaintenanceReceipt,
  type HistoryReader,
  type PublishedHistoryReader,
  type RunStore,
  problem,
} from "../check/index.ts";
import { type Store, all, one, atomic, open } from "./sqlite.ts";
import { io } from "./errors.ts";
import { decode, published, locate } from "./report.ts";
import { verify } from "./manifest.ts";
import { get } from "./objects.ts";
import { copy } from "./sessions.ts";
import { snapshotIndex } from "./read-index.ts";
import { summaryReader } from "./summaries.ts";
import { latest, recovery } from "./lease.ts";
import { rebuild, type Scanner } from "./entries.ts";
const Sequence = Schema.Struct({ seq: Schema.Natural });
function history(s: Store) {
  return all(s, Sequence, "SELECT seq FROM runs WHERE state='published' ORDER BY seq DESC").map(
    (r) => "R" + r.seq,
  );
}
function archive(s: Store, run: string): Archive {
  const data = published(s, run);
  const proof = verify(s, data.dir, data);
  const { links, pi, sources } = proof;
  const { manifest, report, seal } = data;
  const result: Archive = {
    ...(data.legacy ? { legacy: data.legacy } : {}),
    manifest,
    report,
    seal,
    links,
    pi: seal.pi.length ? pi : null,
    origins: seal.origins,
    missing: [],
    get: (d) =>
      io(() => {
        const file = sources.get(d);
        if (file) return new Uint8Array(file);
        assert(seal.objects.includes(d), "Object outside archive");
        return new Uint8Array(get(s, d));
      }),
  };
  s.verified?.archives.set(result, proof);
  return Object.freeze(result);
}
function pin(s: Store, run: string) {
  return atomic(s, () => {
    const { id } = locate(s, run);
    const token = randomUUID();
    s.db.query("INSERT INTO pins VALUES(?,?,?,'read')").run(token, id, String(process.pid));
    return token;
  });
}
const read = Effect.fn("tenet.storage.read")(function* (
  s: Store,
  run: string,
  scanner?: Scanner,
  force = false,
) {
  yield* Effect.acquireRelease(
    io(() => pin(s, run)),
    (token) => io(() => s.db.query("DELETE FROM pins WHERE token=?").run(token)).pipe(Effect.orDie),
  );
  const a = yield* io(() => archive(s, run));
  const missing = yield* io(
    () =>
      one(
        s,
        Schema.Struct({ n: Schema.Natural }),
        "SELECT count(*) n FROM entries WHERE run=?",
        a.report.id,
      )?.n !== new Set(a.links.map((l) => l.conversation + "/" + l.entry)).size,
  );
  if (force || missing) yield* rebuild(s, a, scanner);
  return a;
});
function selected(s: Store, match: RegExpExecArray | null) {
  return match?.[1] ? [match[1]] : history(s);
}
function resolve(s: Store, target: string) {
  const match = /^(R[1-9][0-9]*)(?:\/(F[1-9][0-9]*))?$/u.exec(target);
  const finding = match ? (match[2] ?? null) : null;
  const runs = selected(s, match);
  for (const run of runs) {
    const { report } = archive(s, run);
    if (finding) {
      const f = report.findings.find((f) => f.id === finding);
      assert(f, "Unknown finding");
      return { run, finding, claims: f.claims };
    }
    const row = report.rows.find((r) => r.id === target);
    const claims =
      row?.claims ?? report.claims.filter((c) => match || c.clause === target).map((c) => c.id);
    if (match || claims.length) return { run, finding, claims };
  }
  return null;
}
export function reader(s: Store, scanner?: Scanner): HistoryReader {
  return {
    read: (run) => read(s, run, scanner),
    copy,
    latest: () => io(() => latest(s)),
    resolve: (target) =>
      io(() => resolve(s, target)).pipe(
        Effect.flatMap((r) =>
          r ? Effect.succeed(r) : Effect.fail(problem("History target unavailable")),
        ),
      ),
  };
}
export function rechecks({ s, head }: { s: Store; head: Archive["report"]["head"] }) {
  return io(() =>
    history(s).flatMap((run) => {
      const { report } = published(s, run);
      if (
        !report.recheck ||
        report.head !== head ||
        report.stale ||
        report.end !== "finished" ||
        report.replayedFrom
      )
        return [];
      return [archive(s, run)];
    }),
  );
}
export const priors = Effect.fn("tenet.storage.priors")(function* (
  s: Store,
  plan: Parameters<(typeof RunStore.Service)["priors"]>[0],
  previous?: Archive | null,
) {
  return yield* io(() => {
    const ids = new Set(plan.claims.filter((c) => c.disposition !== "unaffected").map((c) => c.id));
    const result = [];
    for (const run of history(s)) {
      if (!ids.size) break;
      const { report, manifest, seal } = previous?.report.run === run ? previous : archive(s, run);
      for (const claim of report.claims) {
        if (claim.state === "unaffected" || !ids.delete(claim.id)) continue;
        result.push({ run, manifest, proof: seal.proofs, claim });
      }
    }
    return result;
  });
});
export const publishedHistory = Effect.fn("tenet.storage.publishedHistory")(function* (
  root: string,
) {
  const s = yield* snapshotIndex(root);
  if (!s) return null;
  return {
    summaries: { read: summaryReader(s).read },
    latest: () =>
      io(() => {
        const run = latest(s);
        return run ? archive(s, run) : null;
      }),
    read: (run) => io(() => archive(s, run)),
  } satisfies PublishedHistoryReader;
});
export const openHistory = Effect.fn("tenet.storage.history")(function* (
  root: string,
  scanner?: Scanner,
) {
  const s = yield* open(root);
  yield* recovery(s);
  return reader(s, scanner);
});
export const rebuildHistory = Effect.fn("tenet.storage.rebuildHistory")(function* (
  root: string,
  run: string,
  scanner?: Scanner,
) {
  const s = yield* open(root);
  yield* read(s, run, scanner, true);
});

type AuditMatch = Parameters<NonNullable<(typeof RunStore.Service)["priorAudit"]>>[0];

function candidate(s: Store, run: string, match: AuditMatch) {
  const { report, seal } = published(s, run);
  if (!report.maintenance || report.stale || report.end !== "finished") return false;
  if ("request" in match) return report.complete && seal.requestDigest === match.request;
  return decode(MaintenanceReceipt, get(s, report.maintenance.receipt)).cohort === match.cohort;
}

export const priorAudit = Effect.fn("tenet.storage.priorAudit")(function* (
  s: Store,
  match: AuditMatch,
  scanner?: Scanner,
) {
  for (const run of yield* io(() => history(s))) {
    const eligible = yield* io(() => candidate(s, run, match)).pipe(
      Effect.catch(() => Effect.succeed(false)),
    );
    if (!eligible) continue;
    const a = yield* read(s, run, scanner).pipe(Effect.catch(() => Effect.succeed(null)));
    if (a) return a;
  }
  return null;
});
