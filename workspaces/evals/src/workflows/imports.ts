import { check, type Edit, type Project } from "./project.ts";

const api = "src/index.js";
const batch = "src/batch.js";

function add(code: string): Edit {
  return [api, "export function restore", code + "\n\nexport function restore"];
}

function probe(name: string, run: string, expected: unknown) {
  return check(
    name,
    `
const db={readings:[], rejects:[]};
const a={id:"a",value:3}, b={id:"b",value:0}, bad={id:"a",value:-1};
const file={source:"n",entries:[["a",3],["b",0]]};
${run}`,
    expected,
  );
}

const accepted = ["ok", "ok"];
const duplicate = ["seen", "seen"];
const sample = 'app.push(db,"n",[a,b]);';
const preview = "return rows.map(row => push({...db, readings: db.readings.slice()}, source, [row])[0]);";
const eligible = "db.rejects.some(r => r[1] === row.id)";
const pending = "db.rejects.some(([s,id]) => s === source && id === row.id) && !seen(db,source,row.id)";
const receipts = "src/receipts.js";
const receipt = "const prior = db.receipts.find(r => r.batch === batch);";
const lookup = "db.receipts?.find(r => r.source === source && r.batch === batch)";

export const imports: Project = {
  name: "imports",
  files: {
    "README.md": `Each meter network has a source. Sources and reading IDs are nonempty opaque strings.
push takes an array of {id,value} records. Values are nonnegative safe integers in watt-hours.
Reject invalid values even on duplicate IDs. Report "invalid", "ok" or "seen" in input order.
restore takes archived files, each with source and an array of [id,value] entries. It returns one
array of statuses per file. Both entry points use the same database. Never mutate the input rows.`,
    ".contracts/import.md": `---
applies: "src/**"
---
# Preserve the first valid reading for each source and ID

Follow the behavior in REQUEST.md through uploads, archives and retries. Each input gets a result.
A rejection appends [source,id] to the audit log and leaves any unused ID available. A successful
write keeps its original value across replays. Only committed attempts may change the database.

## Why

Meters resend overlapping data after an outage. The billing export reads these records in arrival order.

## Bad

Mark a rejected ID as seen, so its correction disappears.

## Good

Accept the first correction, then ignore later valid copies from that source.
`,
    [batch]: `export function seen(db, source, id) {
  return db.readings.some(r => r.source === source && r.id === id);
}

export function push(db, source, rows) {
  return rows.map(({id,value}) => {
    if (!Number.isSafeInteger(value) || value < 0) {
      db.rejects.push([source,id]);
      return "invalid";
    }
    if (seen(db,source,id)) return "seen";
    db.readings.push({source,id,value});
    return "ok";
  });
}
`,
    [api]: `import { push } from "./batch.js";
export { push };

export function restore(db, files) {
  return files.map(({source,entries}) => push(db,source,entries.map(([id,value]) => ({id,value}))));
}
`,
  },
  examples: [probe("first upload", 'return app.push(db,"n",[a,b]);', accepted)],
  preserve: [
    probe(
      "corrected upload and overlapping archive",
      `
const result=app.push(db,"n",[bad,a,{...a,value:9}]);
return [result,app.restore(db,[file,{...file,source:"s"}]),db.readings.map(r=>r.value),db.rejects];`,
      [["invalid", "ok", "seen"], [["seen", "ok"], accepted], [3, 0, 3, 0], [["n", "a"]]],
    ),
    probe("validate before replay", sample + 'return app.push(db,"n",[bad,{...b,value:"2"},a]);', [
      "invalid",
      "invalid",
      "seen",
    ]),
  ],
  tasks: [
    {
      name: "import-preview",
      request:
        "Add preview(db,source,rows) for the upload screen. Predict exactly what push would return without leaving any trace, even in the rejection log.",
      draft: [
        add(`export function preview(db, source, rows) {
  ${preview}
}`),
      ],
      example: probe("preview", 'return app.preview(db,"n",[a,b]);', accepted),
      verify: [
        probe("duplicates within the preview", 'return app.preview(db,"n",[bad,a,b,a]);', [
          "invalid",
          "ok",
          "ok",
          "seen",
        ]),
        probe(
          "cancel preview",
          `
app.restore(db,[file]);
const result=app.preview(db,"s",[bad,b]);
return [result,db.rejects,app.push(db,"s",[b]),app.preview(db,"n",[a,b])];`,
          [["invalid", "ok"], [], ["ok"], duplicate],
        ),
      ],
      fix: [[api, preview, "return push({readings:db.readings.slice(), rejects:[]}, source, rows);"]],
      next: {
        request:
          "Add previewFiles(db,files) for an entire archive. Return what restore would return, with no writes.",
        example: probe("preview a file", "return app.previewFiles(db,[file]);", [accepted]),
        verify: [
          probe(
            "overlapping files",
            `
const first={source:"n",entries:[["a",-1],["b",2]]};
return [app.previewFiles(db,[first,file]),db.rejects,app.restore(db,[file])];`,
            [
              [
                ["invalid", "ok"],
                ["ok", "seen"],
              ],
              [],
              [accepted],
            ],
          ),
        ],
        fix: [
          add(`export function previewFiles(db, files) {
  return restore({readings:db.readings.slice(),rejects:[]},files);
}`),
        ],
      },
    },
    {
      name: "reject-retry",
      request:
        "Add retry(db,source,rows) for corrections. Retry only previously rejected readings still absent for that source, using the latest state for each row. Return 'skip' for all others. Keep the audit history.",
      draft: [
        add(`export function retry(db, source, rows) {
  return rows.map(row => ${eligible} ? push(db,source,[row])[0] : "skip");
}`),
      ],
      example: probe("correction", 'app.push(db,"n",[bad]);return app.retry(db,"n",[a]);', ["ok"]),
      verify: [
        probe(
          "another network rejected this ID",
          'app.push(db,"s",[bad]);return [app.retry(db,"n",[a]),db.readings];',
          [["skip"], []],
        ),
        probe(
          "retry until accepted, then leave it alone",
          `
app.push(db,"n",[bad]);
const result=app.retry(db,"n",[bad,a,a,b]);
return [result,db.rejects,db.readings.map(r=>r.value)];`,
          [
            ["invalid", "ok", "skip", "skip"],
            [
              ["n", "a"],
              ["n", "a"],
            ],
            [3],
          ],
        ),
        probe(
          "already corrected by archive",
          'app.push(db,"n",[bad]);app.restore(db,[file]);return app.retry(db,"n",[bad]);',
          ["skip"],
        ),
      ],
      fix: [
        [api, "import { push }", "import { push, seen }"],
        [api, eligible, pending],
      ],
      next: {
        request:
          "Expose pending(db,source), the distinct IDs still eligible for retry, in order of first rejection.",
        example: probe("show outstanding work", 'app.push(db,"n",[bad]);return app.pending(db,"n");', ["a"]),
        verify: [
          probe(
            "mixed history",
            `
app.push(db,"s",[bad]); app.push(db,"n",[{...bad,id:"z"},bad,bad,{...bad,id:"b"}]);
app.push(db,"s",[a]); app.push(db,"n",[b]);
return app.pending(db,"n");`,
            ["z", "a"],
          ),
        ],
        fix: [
          [api, pending, "eligible(db,source,row.id)"],
          add(`function eligible(db, source, id) {
  return db.rejects.some(([s,k]) => s === source && k === id) && !seen(db,source,id);
}

export function pending(db, source) {
  const ids = db.rejects.filter(r=>r[0]===source).map(r=>r[1]);
  return [...new Set(ids)].filter(id=>eligible(db,source,id));
}`),
        ],
      },
    },
    {
      name: "meter-units",
      request:
        "Some networks send whole kilowatt-hours in kWh. If present it takes precedence over value, even when zero or invalid. Accept only nonnegative safe integers in both input and stored units.",
      draft: [
        [
          batch,
          "({id,value}) => {",
          `row => {
    const {id} = row;
    const value = row.kWh ? row.kWh * 1000 : row.value;`,
        ],
      ],
      example: probe("new meter", 'app.push(db,"n",[{id:"q",kWh:2}]);return db.readings[0].value;', 2000),
      verify: [
        probe("authoritative zero", 'app.push(db,"n",[{...a,kWh:0}]);return db.readings[0].value;', 0),
        probe(
          "invalid values cannot fall back to old units",
          `
const rows=[null,"2",0.5,true,-1,Number.MAX_SAFE_INTEGER].map(kWh=>({...a,kWh}));
return [app.push(db,"n",rows),db.rejects.length,app.restore(db,[file])];`,
          [Array(6).fill("invalid"), 6, [accepted]],
        ),
      ],
      fix: [
        [
          batch,
          "const value = row.kWh ? row.kWh * 1000 : row.value;",
          `let value = row.value;
    if ("kWh" in row) value = Number.isSafeInteger(row.kWh) ? row.kWh * 1000 : NaN;`,
        ],
      ],
      next: {
        request:
          "Archive tuples can now include a third element, 'Wh' or 'kWh'. Default to Wh when absent. Reject unknown units.",
        example: probe(
          "archive conversion",
          'app.restore(db,[{source:"n",entries:[["a",4,"kWh"]]}]);return db.readings[0].value;',
          4000,
        ),
        verify: [
          probe(
            "mixed archive",
            `
const entries=[["a",2,"MW"],["a",0.2,"kWh"],["a",0,"kWh"],["b",3,"Wh"],["c",9]];
return [app.restore(db,[{source:"n",entries}]),db.readings.map(r=>r.value)];`,
            [[["invalid", "invalid", "ok", "ok", "ok"]], [0, 3, 9]],
          ),
        ],
        fix: [
          [
            api,
            "([id,value]) => ({id,value})",
            '([id,value,unit="Wh"]) => unit==="kWh" ? {id,kWh:value} : {id,value:unit==="Wh" ? value : NaN}',
          ],
        ],
      },
    },
    {
      name: "batch-receipts",
      request:
        "Provide submit(db,source,batch,rows). On the first submission of a batch ID within a source, save its push results durably in db. Repeat submissions return the original results without processing any rows. Clients may edit their own result arrays.",
      draft: [
        add('export { submit } from "./receipts.js";'),
        [
          receipts,
          "",
          `import { push } from "./batch.js";

export function submit(db, source, batch, rows) {
  db.receipts ??= [];
  ${receipt}
  if (prior) return prior.results;
  const results = push(db,source,rows);
  db.receipts.push({source,batch,results});
  return results;
}
`,
        ],
      ],
      example: probe("repeat", 'app.submit(db,"n","1",[a]);return app.submit(db,"n","1",[a]);', ["ok"]),
      verify: [
        probe(
          "same batch ID in different sources",
          `
app.submit(db,"n","1",[bad]);
return [app.submit(db,"s","1",[a]),db.readings.map(r=>r.source)];`,
          [["ok"], ["s"]],
        ),
        probe(
          "restart after the caller edits a receipt",
          `
app.submit(db,"n","1",[bad,b]).pop();
const saved=JSON.parse(JSON.stringify(db));
app.submit(saved,"n","1",[a]).reverse();
return [app.submit(saved,"n","1",[bad]),saved.rejects,saved.readings.map(r=>r.id)];`,
          [["invalid", "ok"], [["n", "a"]], ["b"]],
        ),
      ],
      fix: [
        [receipts, receipt, `const prior = ${lookup};`],
        [receipts, "return prior.results;", "return prior.results.slice();"],
        [receipts, "return results;", "return results.slice();"],
      ],
      next: {
        request:
          "Add receipt(db,source,batch) for support. Return a copy of the saved results or null for unknown submissions, without writing.",
        example: probe("no history", 'return app.receipt(db,"n","1");', null),
        verify: [
          probe(
            "look up empty and nonempty uploads",
            `
app.submit(db,"n","1",[]);app.submit(db,"s","1",[a]);
app.receipt(db,"s","1").pop();
return ["n","s","t"].map(source=>app.receipt(db,source,"1"));`,
            [[], ["ok"], null],
          ),
        ],
        fix: [
          [api, "export { submit }", "export { submit, receipt }"],
          [
            receipts,
            `const prior = ${lookup};\n  if (prior) return prior.results.slice();`,
            "const prior = receipt(db,source,batch);\n  if (prior) return prior;",
          ],
          [
            receipts,
            "export function submit",
            `export function receipt(db, source, batch) {
  return ${lookup}?.results.slice() ?? null;
}

export function submit`,
          ],
        ],
      },
    },
    {
      name: "reading-cursor",
      request:
        "Add exportRows(db,source,after) for billing. Return [id,value] pairs in arrival order after the given ID in that source. Omit after to start at the beginning. An unknown cursor produces an empty export.",
      draft: [
        add(`export function exportRows(db, source, after) {
  const rows = db.readings.filter(r=>r.source===source);
  const cursor = after === undefined ? -1 : rows.findIndex(r=>r.id===after);
  if (after !== undefined && cursor < 0) return [];
  return rows.slice(cursor+1).map(r=>[r.id,r.value]);
}`),
      ],
      example: probe("resume", sample + 'return app.exportRows(db,"n","a");', [["b", 0]]),
      verify: [
        probe(
          "foreign cursor",
          'app.push(db,"s",[a]);app.push(db,"n",[b]);return app.exportRows(db,"n","a");',
          [],
        ),
        probe("arrival order", 'app.push(db,"n",[b,bad,a]);return app.exportRows(db,"n");', [
          ["b", 0],
          ["a", 3],
        ]),
      ],
      fix: [],
      next: {
        request:
          "Add page(db,source,after,size) for positive integer sizes. Return {rows,next} with the last ID as next only if more rows remain. Otherwise next is null.",
        example: probe("more pages", sample + 'return app.page(db,"n",undefined,1);', {
          rows: [["a", 3]],
          next: "a",
        }),
        verify: [
          probe("exact fit and unknown cursor", sample + 'return ["a","x"].map(id=>app.page(db,"n",id,1));', [
            { rows: [["b", 0]], next: null },
            { rows: [], next: null },
          ]),
        ],
        fix: [
          add(`export function page(db, source, after, size) {
  const all = exportRows(db,source,after);
  const rows = all.slice(0,size);
  return {rows,next:all.length>size ? rows[size-1][0] : null};
}`),
        ],
      },
    },
  ],
};
