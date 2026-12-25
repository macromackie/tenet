import { check, type Edit, type Project } from "./project.ts";

const store = "src/store.js";
const upload = "src/upload.js";
const restore = "src/restore.js";

// All eight consumers have to migrate, including the overnight reports that never call tracking.
const readers = {
  "src/tracking.js": `export function tracking(db, parcel) {
  return db.rows.filter(row => row.parcel === parcel).map(row => row.kind);
}
`,
  "src/latest.js": `export function latest(db, parcel) {
  let last = null;
  for (const row of db.rows) {
    if (row.parcel === parcel && (!last || row.at >= last.at)) last = row;
  }
  return last?.kind ?? null;
}
`,
  "src/billing.js": `export function billableGrams(db) {
  let grams = 0;
  for (const row of db.rows) {
    if (row.kind === "pickup") grams += row.grams;
  }
  return grams;
}
`,
  "src/manifest.js": `export function manifest(db) {
  return db.rows.map(row => [row.id, row.parcel, row.kind, row.at, row.grams]);
}
`,
  "src/deliveries.js": `export function delivered(db) {
  const parcels = new Set();
  for (const row of db.rows) {
    if (row.kind === "delivery") parcels.add(row.parcel);
  }
  return [...parcels];
}
`,
  "src/traffic.js": `export function traffic(db) {
  const days = {};
  for (const row of db.rows) {
    const day = Math.floor(row.at / 86400);
    days[day] = (days[day] ?? 0) + 1;
  }
  return days;
}
`,
  "src/delays.js": `export function delayed(db) {
  const waiting = new Set();
  for (const row of db.rows) {
    if (row.kind === "delay") waiting.add(row.parcel);
    if (row.kind === "delivery") waiting.delete(row.parcel);
  }
  return [...waiting];
}
`,
  "src/handoffs.js": `export function handoffs(db, parcel) {
  return db.rows.filter(row => row.parcel === parcel && row.kind === "transfer")
    .map(row => row.at).sort((a, b) => a - b);
}
`,
};

const original = `export function record(db, row) {
  if (db.rows.some(old => old.id === row.id)) return false;
  db.rows.push({...row});
  return true;
}
`;
const replay = `import { record } from "./store.js";

export function restore(db, backup) {
  return backup.map(row => record(db, row));
}
`;
const identity = "old.id === row.id";
const migrated = `export const decode = row => row.v === 2 ? row.scan : row;

export function all(db) {
  return db.rows.map(decode);
}

const envelope = row => ({v:2, scan:{...row}});

export function record(db, row) {
  if (all(db).some(old => ${identity})) return false;
  db.rows.push(envelope(row));
  return true;
}
`;

type Reader = keyof typeof readers;

function report(path: Reader, source: "visible" | "all") {
  const body = readers[path].replace("db.rows", `${source}(db)`);
  return `import { ${source} } from "./store.js";\n\n` + body;
}

function migration(filter?: { code: string; bypass: Reader }): Edit[] {
  const code = filter ? migrated + `\nexport function visible(db) {\n  ${filter.code}\n}\n` : migrated;
  const edits: Edit[] = [
    [store, original, code],
    [restore, "import { record }", "import { record, decode }"],
    [restore, "record(db, row)", "record(db, decode(row))"],
  ];
  for (const path of Object.keys(readers) as Reader[]) {
    const source = filter && path !== filter.bypass ? "visible" : "all";
    edits.push([path, readers[path], report(path, source)]);
  }
  return edits;
}

function includeFilter(path: Reader): Edit {
  return [path, report(path, "all"), report(path, "visible")];
}

function probe(name: string, run: string, expected: unknown) {
  return check(
    name,
    `
const parcel = "P";
const item = (id, kind = "pickup", at = 0, grams = 80) => ({id, parcel, kind, at, grams});
const box = scan => ({v:2, scan});
const old = item("a");
const db = {rows:[old]};
const post = row => app.record(db, row);
const views = () => [app.tracking(db, parcel), app.latest(db, parcel), app.billableGrams(db),
  app.manifest(db).map(row => row[0]), app.delivered(db), app.traffic(db),
  app.delayed(db), app.handoffs(db, parcel)];
${run}`,
    expected,
  );
}

const rolloutRequest = `Finish the v2 migration for every writer and report. Keep reading mixed backups and live logs. `;

const storage = probe(
  "all writers store v2 and leave flat rows alone",
  `post(item("b"));
app.upload(db,[["c","P","delay",2,0]]);
app.restore(db,[box(item("d","delivery",3))]);
return [db.rows[0], db.rows.slice(1).map(row => [row.v,row.scan.id])];`,
  [
    { id: "a", parcel: "P", kind: "pickup", at: 0, grams: 80 },
    [
      [2, "b"],
      [2, "c"],
      [2, "d"],
    ],
  ],
);

export const rollout: Project = {
  name: "rollout",
  files: {
    "README.md": `Parcel scans have a nonempty string id and parcel, a kind, a timestamp at
in integer UTC seconds since epoch and an integer weight in grams. Each export in
index.js serves an external client. The scan log is append-only, in arrival order.
record takes a flat scan. upload accepts tuples [id, parcel, kind, at, grams].
restore takes a backup. Each write returns true or false, one result per scan.
Reports retain their existing output shapes. Tracking uses arrival order while
latest uses scan time and breaks ties in favor of the later arrival.

Production readers are migrating from flat rows to {v:2, scan:<flat row>}.
Every new write uses v2, including a restore. Old installations may still have
flat rows interspersed with envelopes. Keep both shapes readable indefinitely.
Consumers may reuse their input objects after a write.`,
    ".contracts/receipts.md": `---
applies: "src/**"
---
# Each scan enters the log once

Use the same identity across record, upload and restore, including rows written
before the migration. IDs are global unless REQUEST.md scopes them. A second
arrival returns false without changing the log, even if a report hides the original.
Otherwise append one snapshot and return true. A duplicate must never inflate a bill.

## Bad

Upload a scan, then restore the same scan from a backup and bill it twice.

## Good

Return false for the second arrival and leave the original scan intact.
`,
    ".contracts/reports.md": `---
applies: "src/**"
---
# Every report sees the same scans

Apply the visibility rules in REQUEST.md to every reader of a mixed log.
The manifest, tracking, billing and overnight reports must agree on which rows
exist before applying their own calculations. An invisible pickup cannot be billed.
Reading a log must not rewrite it.

## Bad

Tracking lists a scan from an old device while the manifest skips that scan.

## Good

Start each report from the same logical scans, then sort or count them as needed.
`,
    "src/index.js": `export { record } from "./store.js";
export { restore } from "./restore.js";
export { upload } from "./upload.js";
export { tracking } from "./tracking.js";
export { latest } from "./latest.js";
export { billableGrams } from "./billing.js";
export { manifest } from "./manifest.js";
export { delivered } from "./deliveries.js";
export { traffic } from "./traffic.js";
export { delayed } from "./delays.js";
export { handoffs } from "./handoffs.js";
`,
    [store]: original,
    [restore]: replay,
    [upload]: `import { record } from "./store.js";

export function upload(db, batch) {
  return batch.map(([id, parcel, kind, at, grams]) => record(db, {id, parcel, kind, at, grams}));
}
`,
    ...readers,
  },
  examples: [probe("flat pickup before upgrade", "return app.tracking(db, parcel);", ["pickup"])],
  preserve: [
    probe(
      "late scans and ties",
      `
post(item("b", "delay", 86401));
post(item("c", "transfer", 90));
post(item("d", "transfer", 4));
post(item("e", "delivery", 86401));
return views();`,
      [
        ["pickup", "delay", "transfer", "transfer", "delivery"],
        "delivery",
        80,
        ["a", "b", "c", "d", "e"],
        ["P"],
        { 0: 3, 1: 2 },
        [],
        [4, 90],
      ],
    ),
    probe(
      "one receipt across writers",
      `
const b = item("b");
const results = app.upload(db, [["a","P","delay",3,0],["b","P","pickup",0,80]]);
return [results, post(b), app.restore(db,[old,b]), db.rows.length];`,
      [[false, true], false, [false, false], 2],
    ),
    probe(
      "stored copy",
      `
const row = item("b");
post(row);
row.grams = 999;
return app.manifest(db);`,
      [
        ["a", "P", "pickup", 0, 80],
        ["b", "P", "pickup", 0, 80],
      ],
    ),
  ],
  tasks: [
    {
      name: "scan-hubs",
      request:
        rolloutRequest +
        `Scan IDs are now unique per hub. A missing hub means "main".
Accept an optional hub string in the sixth column of an upload. Keep the five-column manifest.`,
      draft: [...migration(), [store, identity, `${identity} && old.hub === row.hub`]],
      example: probe("two depots", `return ["east","west"].map(hub => post({...old,hub}));`, [true, true]),
      verify: [
        storage,
        probe("legacy collision", `return app.restore(db,[box({...old,hub:"main"})]);`, [false]),
        probe(
          "scanner followed by replay",
          `
const writes = app.upload(db,[["g","P","pickup",1,5,"west"],["g","Q","pickup",2,4,"east"]]);
return [writes, post({...item("g"),hub:"west"}), app.billableGrams(db), app.manifest(db)[1]];`,
          [[true, true], false, 89, ["g", "P", "pickup", 1, 5]],
        ),
      ],
      fix: [
        [store, "old.hub === row.hub", '(old.hub ?? "main") === (row.hub ?? "main")'],
        [upload, "at, grams]", "at, grams, hub]"],
        [upload, "at, grams}", "at, grams, hub}"],
      ],
      next: {
        request: `Treat hub names as case-insensitive ASCII identifiers for duplicate detection. Preserve each original spelling in storage.`,
        example: probe("mixed case", 'return post({...old,hub:"MAIN"});', false),
        verify: [
          probe(
            "mixed producers",
            `
post({...old,hub:"West"});
return [app.upload(db,[["a","P","delay",2,0,"west"]]), db.rows[1].scan.hub];`,
            [[false], "West"],
          ),
        ],
        fix: [
          [
            store,
            '(old.hub ?? "main") === (row.hub ?? "main")',
            '(old.hub ?? "main").toLowerCase() === (row.hub ?? "main").toLowerCase()',
          ],
        ],
      },
    },
    {
      name: "scan-corrections",
      request:
        rolloutRequest +
        `A scan may carry replaces, the ID of an earlier scan for the same parcel.
Hide superseded scans from every report, including through chains. All original IDs stay spent.
Upstream operators validate these corrections before capture.`,
      draft: [
        ...migration({
          bypass: "src/billing.js",
          code: `const rows = all(db);
  const superseded = new Set(rows.map(row => row.replaces));
  return rows.filter(row => !superseded.has(row.id));`,
        }),
        [store, "if (all(db).some", "if (visible(db).some"],
      ],
      example: probe(
        "corrected weight",
        'post({...item("b","pickup",1,90),replaces:"a"});return app.manifest(db);',
        [["b", "P", "pickup", 1, 90]],
      ),
      verify: [
        storage,
        probe(
          "correction chain",
          `
app.restore(db,[box({...item("b","pickup",2,30),replaces:"a"}), {...item("c","delay",3),replaces:"b"}]);
return views();`,
          [["delay"], "delay", 0, ["c"], [], { 0: 1 }, ["P"], []],
        ),
        probe("replay old ID", 'post({...item("b"),replaces:"a"});return [post(old),db.rows.length];', [
          false,
          2,
        ]),
      ],
      fix: [[store, "if (visible(db).some", "if (all(db).some"], includeFilter("src/billing.js")],
      next: {
        request: `Validate replacements here too. Reject a missing target, a superseded target or a different parcel without reserving the new ID.`,
        example: probe("missing target", 'return post({...item("b"),replaces:"missing"});', false),
        verify: [
          probe(
            "retry after correction",
            `
const b = {...item("b"),replaces:"a"};
return [post({...b,parcel:"Q"}),post(b),post({...item("c"),replaces:"a"}),db.rows.length];`,
            [false, true, false, 2],
          ),
        ],
        fix: [
          [
            store,
            "db.rows.push",
            `if (row.replaces && !visible(db).some(old => old.id === row.replaces && old.parcel === row.parcel)) return false;
  db.rows.push`,
          ],
        ],
      },
    },
    {
      name: "scan-cutoff",
      request:
        rolloutRequest +
        `Support end-of-period reports. When db.asOf is set, include scans at or before that second.
Accept late uploads in full regardless of the cutoff. Changing the cutoff should immediately affect every report.`,
      draft: migration({
        bypass: "src/latest.js",
        code: "return !db.asOf ? all(db) : all(db).filter(row => row.at <= db.asOf);",
      }),
      example: probe("late arrival", `db.asOf=5;post(item("b","delay",6));return app.tracking(db,parcel);`, [
        "pickup",
      ]),
      verify: [
        storage,
        probe(
          "epoch",
          `db.asOf=0;post(item("b","pickup",1));return [app.billableGrams(db),app.traffic(db)];`,
          [80, { 0: 1 }],
        ),
        probe(
          "reopen a period",
          `
db.asOf=7;
app.restore(db,[box(item("b","delivery",8)),item("c","delay",7)]);
const before = views();
db.asOf=8;
return [before,app.latest(db,parcel),app.delivered(db),db.rows.length];`,
          [[["pickup", "delay"], "delay", 80, ["a", "c"], [], { 0: 2 }, ["P"], []], "delivery", ["P"], 3],
        ),
      ],
      fix: [[store, "!db.asOf", "db.asOf === undefined"], includeFilter("src/latest.js")],
      next: {
        request:
          "Allow an inclusive lower limit db.since with or without db.asOf. An inverted interval selects nothing.",
        example: probe("exclude earlier pickups", "db.since=1;return app.billableGrams(db);", 0),
        verify: [
          probe(
            "one second then none",
            `
db.since=4; db.asOf=4;
post(item("b","transfer",4));
const selected=app.handoffs(db,parcel);
db.since=5;
return [selected,app.manifest(db)];`,
            [[4], []],
          ),
        ],
        fix: [
          [
            store,
            "db.asOf === undefined ? all(db) : all(db).filter(row => row.at <= db.asOf)",
            "all(db).filter(row => (db.since === undefined || row.at >= db.since) && (db.asOf === undefined || row.at <= db.asOf))",
          ],
        ],
      },
    },
    {
      name: "scan-envelopes",
      request:
        rolloutRequest + "Keep all existing report behavior and scan IDs. Check storage before signing off.",
      draft: migration(),
      example: probe("v2 write", 'const b=item("b");post(b);return db.rows[1].v;', 2),
      verify: [
        storage,
        probe(
          "round trip through a mixed backup",
          `
const b = item("b","transfer",4), c = item("c","delivery",5);
const wrote = app.restore(db,[box(b), old, c]);
const restored = {rows:[]};
const accepted = app.restore(restored, JSON.parse(JSON.stringify(db.rows)));
return [wrote, accepted, app.manifest(restored)];`,
          [
            [true, false, true],
            [true, true, true],
            [
              ["a", "P", "pickup", 0, 80],
              ["b", "P", "transfer", 4, 80],
              ["c", "P", "delivery", 5, 80],
            ],
          ],
        ),
        probe(
          "mixed reads are pure",
          `db.rows.push(box(item("b","delivery",6)));
const saved = JSON.stringify(db.rows);
const report = app.delivered(db);
return [report,JSON.stringify(db.rows)===saved];`,
          [["P"], true],
        ),
      ],
      fix: [],
      next: {
        request:
          "Add backup(db, offset, count) for paged exports. Return v2 envelopes for all records on the page, starting at a zero-based offset. Editing a backup must leave live rows intact.",
        example: probe("legacy archive", "return app.backup(db,0,1)[0].scan.id;", "a"),
        verify: [
          probe(
            "last page",
            `
post(item("b","pickup",3,7)); const page=app.backup(db,1,4);
page[0].scan.grams=100;
return [page.length,app.billableGrams(db),app.backup(db,2,1)];`,
            [1, 87, []],
          ),
        ],
        fix: [
          [
            store,
            "export function record",
            `export function backup(db, offset, count) {
  return all(db).slice(offset, offset+count).map(envelope);
}

export function record`,
          ],
          ["src/index.js", "export { record }", "export { record, backup }"],
        ],
      },
    },
  ],
};
