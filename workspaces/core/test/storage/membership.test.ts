import { strict as assert } from "node:assert";
import { expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { type EntryLink, type Lease, type Publication, RunStore } from "../../src/check/index.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
import { publishedHistory, rebuildHistory } from "../../src/storage/history.ts";
import { service } from "../../src/storage/runs.ts";
import { open, type Store } from "../../src/storage/sqlite.ts";
import { check, fixture } from "../check/driver.ts";
import { scoped } from "../fixture.ts";

const rows = Array.from(Array(64).keys(), (i) => "row-" + i);
const claims = Array.from(Array(400).keys(), (i) => fingerprint(i));
const delegate: EntryLink = {
  conversation: 1,
  entry: 7206,
  task: 1,
  kind: "toolResult",
  worker: "root",
  call: "delegate",
  artifact: null,
  rows,
  claims,
};
const links = [
  delegate,
  { ...delegate, conversation: 2, claims: [] },
  { ...delegate, entry: 7207, rows: [] },
];

function publishing(root: string) {
  return Layer.effect(
    RunStore,
    Effect.gen(function* () {
      const store = yield* open(root);
      const runs = service(store);
      store.db.exec(`
        CREATE TEMP TABLE attempts(kind TEXT);
        CREATE TEMP TRIGGER count_rows BEFORE INSERT ON entry_rows
          BEGIN INSERT INTO attempts VALUES('row'); END;
        CREATE TEMP TRIGGER count_claims BEFORE INSERT ON entry_claims
          BEGIN INSERT INTO attempts VALUES('claim'); END;`);
      return {
        ...runs,
        publish: Effect.fnUntraced(function* (lease: Lease, value: Publication) {
          const report = yield* runs.publish(lease, { ...value, entries: links });
          const counts = store.db.query(
            "SELECT kind,count(*) AS n FROM attempts GROUP BY kind ORDER BY kind",
          );
          expect(counts.all()).toEqual([
            { kind: "claim", n: claims.length * 2 },
            { kind: "row", n: rows.length * 2 },
          ]);
          return report;
        }),
      };
    }),
  );
}

function membership({ db }: Store, run: string) {
  for (const [table, column, ids, other] of [
    ["entry_rows", "rowId", rows, { conversation: 2, entry: 7206 }],
    ["entry_claims", "claim", claims, { conversation: 1, entry: 7207 }],
  ] as const) {
    const lookup = db.query(
      `SELECT conversation,entry FROM ${table} WHERE run=? AND ${column}=? ORDER BY conversation,entry`,
    );
    for (const id of ids)
      expect(lookup.all(run, id)).toEqual([{ conversation: 1, entry: 7206 }, other]);
    expect(db.query(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({ n: ids.length * 2 });
  }
}

test("delegate membership is linear and survives a verified journal rebuild", async () => {
  using repo = fixture();
  const report = await Effect.runPromise(check(repo.root, { calls: 0 }, publishing(repo.root)));
  await scoped(function* () {
    const store = yield* open(repo.root);
    membership(store, report.id);
    const original = yield* service(store).read(report.run);
    expect(original.links).toEqual(links);
    store.db.exec("DELETE FROM entries");
    yield* rebuildHistory(repo.root, report.run, () => Effect.succeed(links));
    membership(store, report.id);
    const rebuilt = yield* service(store).read(report.run);
    expect(rebuilt.manifest).toBe(original.manifest);
    expect(rebuilt.links).toEqual(links);
  });
});

test("read-only history accepts v2 and writable open projects distinct memberships", async () => {
  using repo = fixture();
  const report = await repo.run();
  await scoped(function* () {
    const { db } = yield* open(repo.root);
    db.exec(`
      DROP TABLE entry_rows;
      DROP TABLE entry_claims;
      CREATE TABLE entry_claims(run TEXT,conversation INTEGER,entry INTEGER,rowId TEXT,claim TEXT,
 PRIMARY KEY(run,conversation,entry,rowId,claim),FOREIGN KEY(run,conversation,entry) REFERENCES entries ON DELETE CASCADE) STRICT;
      CREATE INDEX row_claims ON entry_claims(run,rowId,claim);
      CREATE INDEX claims ON entry_claims(run,claim);
      PRAGMA user_version=2;`);
    for (const row of ["mail", "delivery"])
      for (const claim of ["a", "b"])
        db.query("INSERT INTO entry_claims SELECT run,conversation,entry,?,? FROM entries").run(
          row,
          fingerprint(claim),
        );
    const history = yield* publishedHistory(repo.root);
    assert(history);
    expect((yield* history.read(report.run)).report.id).toBe(report.id);
    expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: 2 });
    const upgraded = yield* open(repo.root);
    expect(upgraded.db.query("SELECT rowId FROM entry_rows ORDER BY rowId").values()).toEqual([
      ["delivery"],
      ["mail"],
    ]);
    expect(upgraded.db.query("SELECT claim FROM entry_claims ORDER BY claim").values()).toEqual(
      [fingerprint("a"), fingerprint("b")].sort().map((id) => [id]),
    );
    expect((yield* service(upgraded).read(report.run)).report.id).toBe(report.id);
  });
});
