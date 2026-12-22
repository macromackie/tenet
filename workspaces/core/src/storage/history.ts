import { join } from "node:path";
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
import { get, packed } from "./objects.ts";
import { copy } from "./sessions.ts";
import { statusArchive } from "./status.ts";
import { snapshotIndex } from "./read-index.ts";
import { summaryReader } from "./summaries.ts";
import { latest, recovery } from "./lease.ts";
import { rebuild, type Scanner } from "./entries.ts";
const Sequence = Schema.Struct({ seq: Schema.Natural });
function history(store: Store) {
  return all(store, Sequence, "SELECT seq FROM runs WHERE state='published' ORDER BY seq DESC").map(
    ({ seq }) => "R" + seq,
  );
}
function archive({ store, run }: { store: Store; run: string }): Archive {
  const data = published({ store, run });
  const proof = verify({ store, dir: data.dir, data });
  const { links, pi, sources } = proof;
  const { manifest, report, seal } = data;
  const path = join(data.dir, "objects.pack");
  const members = new Set(seal.objects);
  const result: Archive = {
    manifest,
    report,
    seal,
    links,
    pi: seal.pi.length ? pi : null,
    origins: seal.origins,
    missing: [],
    get: (digest) =>
      io(() => {
        const file = sources.get(digest);
        if (file) return new Uint8Array(file);
        assert(members.has(digest), "Object outside archive");
        return new Uint8Array(packed({ store, path, id: digest }));
      }),
  };
  store.verified?.archives.set(result, proof);
  return Object.freeze(result);
}
function pin({ store, run }: { store: Store; run: string }) {
  return atomic(store, () => {
    const { id } = locate({ store, run });
    const token = randomUUID();
    store.db.query("INSERT INTO pins VALUES(?,?,?,'read')").run(token, id, String(process.pid));
    return token;
  });
}
const read = Effect.fn("tenet.storage.read")(function* ({
  store,
  run,
  scanner,
  force = false,
}: {
  store: Store;
  run: string;
  scanner?: Scanner | undefined;
  force?: boolean;
}) {
  yield* Effect.acquireRelease(
    io(() => pin({ store, run })),
    (token) =>
      io(() => store.db.query("DELETE FROM pins WHERE token=?").run(token)).pipe(Effect.orDie),
  );
  const record = yield* io(() => archive({ store, run }));
  const missing = yield* io(
    () =>
      one(
        store,
        Schema.Struct({ n: Schema.Natural }),
        "SELECT count(*) n FROM entries WHERE run=?",
        record.report.id,
      )?.n !== new Set(record.links.map((link) => link.conversation + "/" + link.entry)).size,
  );
  if (force || missing) yield* rebuild({ store, archive: record, scanner });
  return record;
});
function selected({ store, match }: { store: Store; match: RegExpExecArray | null }) {
  return match?.[1] ? [match[1]] : history(store);
}
function resolve({ store, target }: { store: Store; target: string }) {
  const match = /^(R[1-9][0-9]*)(?:\/(F[1-9][0-9]*))?$/u.exec(target);
  const finding = match ? (match[2] ?? null) : null;
  const runs = selected({ store, match });
  for (const run of runs) {
    const { report } = archive({ store, run });
    if (finding) {
      const found = report.findings.find((item) => item.id === finding);
      assert(found, "Unknown finding");
      return { run, finding, claims: found.claims };
    }
    const row = report.rows.find((item) => item.id === target);
    const claims =
      row?.claims ??
      report.claims.filter((claim) => match || claim.clause === target).map((claim) => claim.id);
    if (match || claims.length) return { run, finding, claims };
  }
  return null;
}
export function reader({
  store,
  scanner,
}: {
  store: Store;
  scanner?: Scanner | undefined;
}): HistoryReader {
  return {
    read: (run) => read({ store, run, scanner }),
    copy,
    latest: () => io(() => latest(store)),
    resolve: (target) =>
      io(() => resolve({ store, target })).pipe(
        Effect.flatMap((result) =>
          result ? Effect.succeed(result) : Effect.fail(problem("History target unavailable")),
        ),
      ),
  };
}
export function rechecks({ store, head }: { store: Store; head: Archive["report"]["head"] }) {
  return io(() =>
    history(store).flatMap((run) => {
      const { report } = published({ store, run });
      if (
        !report.recheck ||
        report.head !== head ||
        report.stale ||
        report.end !== "finished" ||
        report.replayedFrom
      )
        return [];
      return [archive({ store, run })];
    }),
  );
}
export const priors = Effect.fn("tenet.storage.priors")(function* ({
  store,
  plan,
  previous,
}: {
  store: Store;
  plan: Parameters<(typeof RunStore.Service)["priors"]>[0];
  previous?: Archive | null | undefined;
}) {
  return yield* io(() => {
    if (store.lease) store.verified?.rememberCurrent(plan);
    const ids = new Set(
      plan.claims.filter((claim) => claim.disposition !== "unaffected").map((claim) => claim.id),
    );
    const result = [];
    for (const run of history(store)) {
      if (!ids.size) break;
      const { report, manifest, seal } =
        previous?.report.run === run ? previous : archive({ store, run });
      for (const claim of report.claims) {
        if (claim.state === "unaffected" || !ids.delete(claim.id)) continue;
        result.push({ run, manifest, proof: seal.proofs, claim });
      }
    }
    return result;
  });
});
function observer<A>(store: Store, load: (input: { store: Store; run: string }) => A) {
  return {
    summaries: { read: summaryReader(store).read },
    latest: () =>
      io(() => {
        const run = latest(store);
        return run ? load({ store, run }) : null;
      }),
    read: (run: string) => io(() => load({ store, run })),
  };
}

export const publishedHistory = Effect.fn("tenet.storage.publishedHistory")(function* (
  root: string,
) {
  const store = yield* snapshotIndex(root);
  if (!store) return null;
  return observer(store, archive) satisfies PublishedHistoryReader;
});

export const statusHistory = Effect.fn("tenet.storage.statusHistory")(function* (root: string) {
  const store = yield* snapshotIndex(root);
  if (!store) return null;
  return {
    ...observer(store, statusArchive),
    peekReport: (run: string, head: Archive["report"]["head"]) =>
      io(() => {
        if (locate({ store, run }).head !== head) return null;
        return published({ store, run }).report;
      }),
  };
});
export type StatusHistory = NonNullable<Effect.Success<ReturnType<typeof statusHistory>>>;
export const openHistory = Effect.fn("tenet.storage.history")(function* (
  root: string,
  scanner?: Scanner,
) {
  const store = yield* open(root);
  yield* recovery(store);
  return reader({ store, scanner });
});
export const rebuildHistory = Effect.fn("tenet.storage.rebuildHistory")(function* (
  root: string,
  run: string,
  scanner?: Scanner,
) {
  const store = yield* open(root);
  yield* read({ store, run, scanner, force: true });
});

type AuditMatch = Parameters<NonNullable<(typeof RunStore.Service)["priorAudit"]>>[0];

function candidate({ store, run, match }: { store: Store; run: string; match: AuditMatch }) {
  const { report, seal } = published({ store, run });
  if (!report.maintenance || report.stale || report.end !== "finished") return false;
  if ("request" in match) return report.complete && seal.requestDigest === match.request;
  return (
    decode({ schema: MaintenanceReceipt, raw: get({ store, id: report.maintenance.receipt }) })
      .cohort === match.cohort
  );
}

export const priorAudit = Effect.fn("tenet.storage.priorAudit")(function* ({
  store,
  match,
  scanner,
}: {
  store: Store;
  match: AuditMatch;
  scanner?: Scanner | undefined;
}) {
  for (const run of yield* io(() => history(store))) {
    const eligible = yield* io(() => candidate({ store, run, match })).pipe(
      Effect.catch(() => Effect.succeed(false)),
    );
    if (!eligible) continue;
    const record = yield* read({ store, run, scanner }).pipe(
      Effect.catch(() => Effect.succeed(null)),
    );
    if (record) return record;
  }
  return null;
});
