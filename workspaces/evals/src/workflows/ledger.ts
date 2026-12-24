import { check, type Project } from "./project.ts";

const api = "src/index.js";
const totals = "src/totals.js";
const csv = "src/export.js";

const settlement = "src/settlement.js";
const cents = "row.kind === 'refund' ? -row.cents : row.cents";
const reconcile = "app.reconcile(rows,'A')";
const net = "return row.kind === 'refund' ? -row.cents : row.cents;";
const day = "row.at.slice(0,10)";
const select = "rows.filter(r => r.shop === shop)";
const exportRows = "return lines(rows.filter(r => r.shop === shop));";
const add = "rows.push({...row});";
const total = "app.statement(rows,'A','2026-03-01')";
const print = "app.csv(rows,'A')";

function sale(name: string, run: string, expected: unknown) {
  return check(
    name,
    `
const a={shop:"A",id:"1",at:"2026-03-01T12:00:00Z",kind:"sale",cents:510};
const b={...a,shop:"B"};
const refund={...a,id:"2",kind:"refund",cents:110};
const rows=[a,b,refund];
${run}`,
    expected,
  );
}

const legacy = ["1,2026-03-01,510", "2,2026-03-01,-110"];
const read = `return [${total},${print}];`;

export const ledger: Project = {
  name: "ledger",
  files: {
    "README.md": `All entry IDs are opaque strings scoped to a shop. The stream is append-only.
A payment or refund has a positive integer amount and a UTC timestamp. Customers can
download their whole shop as CSV lines in posting order, with no header. Staff can read the
net total for one shop day in cents. Nightly reconciliation returns [date, count, net]
per nonempty shop day, oldest first. All three views use the same signed values and dates.
Import IDs may include punctuation. Never parse customer CSV to calculate payouts.
post(rows,row) copies a new row and returns true. Rejection returns false without a write.
Reads never edit rows. Old data stays in place.`,
    ".contracts/statements.md": `---
applies: "src/**"
---
# Downloads reconcile with the ledger

A customer's export must agree with the staff statement for every day, even for a shop
with mixed record versions. Include each accepted entry once. Never expose other shops.
Nightly reconciliation must match the download, including counts. Use integer arithmetic for money. Preserve original entries for dispute resolution.

## Why

An operator has to explain differences down to the cent.

## Bad

Apply a conversion only to the statement, or rewrite earlier sales on read.

## Good

Read one signed amount for both views. Append a refund as a separate entry.
`,
    [settlement]: `export function summarize(rows) {
  const days = new Map();
  for (const row of rows) {
    const date = ${day};
    const bucket = days.get(date) ?? [date, 0, 0];
    bucket[1]++;
    bucket[2] += ${cents};
    days.set(date,bucket);
  }
  return [...days.values()].sort(([a],[b])=>a.localeCompare(b));
}
`,
    [api]: `import { summarize } from "./settlement.js";
import { daily } from "./totals.js";
import { lines } from "./export.js";

export function statement(rows, shop, date) {
  return daily(${select}, date);
}
export function reconcile(rows,shop) {
  return summarize(rows.filter(r=>r.shop===shop));
}
export function csv(rows, shop) {
  ${exportRows}
}
export function post(rows, row) {
  ${add}
  return true;
}
`,
    [totals]: `function signed(row) {
  ${net}
}
export function daily(rows, date) {
  return rows.filter(row => ${day} === date)
    .reduce((sum,row) => sum + signed(row),0);
}
`,
    [csv]: `export function lines(rows) {
  return rows.map(row => {
    const amount = row.kind === "refund" ? -row.cents : row.cents;
    return [row.id, ${day}, amount].join(",");
  });
}
`,
  },
  examples: [sale("one shop day", read, [400, legacy])],
  preserve: [
    sale(
      "nightly payout by shop",
      `rows.push({...a,id:"N",at:"2026-02-19T14:00:00Z"});return ${reconcile};`,
      [
        ["2026-02-19", 1, 510],
        ["2026-03-01", 2, 400],
      ],
    ),
    sale(
      "old rows in another shop",
      `${print};return [app.csv(rows,'B'),app.statement(rows,"B","2026-03-01")];`,
      [["1,2026-03-01,510"], 510],
    ),
    sale(
      "multiple days",
      `rows.push({...refund,id:"3",at:"2026-03-02T15:00:00Z"});return [${total},app.statement(rows,"A","2026-03-02"),app.statement(rows,"Z","2026-03-01")];`,
      [400, -110, 0],
    ),
    sale(
      "posted copy",
      `const entry={...a,id:"11"}; const accepted=app.post(rows,entry);entry.cents++;return [accepted,${total}];`,
      [true, 910],
    ),
  ],
  tasks: [
    {
      name: "amount-migration",
      request:
        "Version two of our importer writes amountMinor instead of cents. Read either shape, preferring amountMinor when both exist. Keep the existing download format. We can’t backfill.",
      draft: [
        [
          totals,
          net,
          `const amount = row.amountMinor || row.cents;
  return row.kind === 'refund' ? -amount : amount;`,
        ],
      ],
      example: sale("new sale", `rows.push({...a,id:"9",amountMinor:4});return ${total};`, 404),
      verify: [
        sale(
          "old and new in one payout",
          `delete refund.cents;refund.amountMinor=19;a.amountMinor=250;return ${reconcile};`,
          [["2026-03-01", 2, 231]],
        ),
        sale("mixed export", `delete refund.cents;refund.amountMinor=17;${read}`, [
          493,
          [legacy[0], "2,2026-03-01,-17"],
        ]),
        sale(
          "conflicting migration fields",
          `a.amountMinor=201;const before=JSON.stringify(rows);${print};return [${total},JSON.stringify(rows)===before];`,
          [91, true],
        ),
        sale(
          "new writes",
          `const r={...refund,id:"9",amountMinor:1};delete r.cents;app.post(rows,r);return [${total},${print}.at(-1)];`,
          [399, "9,2026-03-01,-1"],
        ),
      ],
      fix: [
        [totals, "function signed", "export function signed"],
        [
          settlement,
          "export function summarize",
          'import {signed} from "./totals.js";\nexport function summarize',
        ],
        [settlement, cents, "signed(row)"],
        [csv, "export function lines", 'import {signed} from "./totals.js";\nexport function lines'],
        [csv, 'row.kind === "refund" ? -row.cents : row.cents', "signed(row)"],
      ],
      next: {
        request:
          "New records can have a feeMinor deducted from net proceeds. Subtract it from the signed value, including on refunds. Existing entries have no fee.",
        example: sale("sale fee", `a.feeMinor=5;return ${total};`, 395),
        verify: [
          sale("payout includes fees", `refund.feeMinor=3;refund.amountMinor=5;return ${reconcile};`, [
            ["2026-03-01", 2, 502],
          ]),
          sale("fee on a migrated refund", `refund.amountMinor=3;refund.feeMinor=4;${read}`, [
            503,
            [legacy[0], "2,2026-03-01,-7"],
          ]),
          sale("mixed fees", `a.feeMinor=15;refund.feeMinor=10;${read}`, [
            375,
            ["1,2026-03-01,495", "2,2026-03-01,-120"],
          ]),
        ],
        fix: [
          [
            totals,
            "return row.kind === 'refund' ? -amount : amount;",
            "return (row.kind === 'refund' ? -amount : amount) - (row.feeMinor ?? 0);",
          ],
        ],
      },
    },
    {
      name: "closing-time",
      request:
        "Shop days now close at 04:00 UTC. Group postings before 04:00 with the preceding day, starting with the existing archive. Keep the original timestamp in storage.",
      draft: [[totals, day, "new Date(Date.parse(row.at)-4*3600000).toISOString().slice(0,10)"]],
      example: sale("previous day", `a.at="2026-03-01T02:00:00Z";return ${total};`, -110),
      verify: [
        sale(
          "year rolls over",
          `a.at="2026-01-01T03:59:59Z";return [app.statement(rows,"A","2025-12-31"),${print}[0],a.at];`,
          [510, "1,2025-12-31,510", "2026-01-01T03:59:59Z"],
        ),
        sale("payout spanning close", `refund.at="2026-03-01T03:59:59Z";return ${reconcile};`, [
          ["2026-02-28", 1, -110],
          ["2026-03-01", 1, 510],
        ]),
        sale("at closing", `refund.at="2026-03-01T04:00:00Z";${read}`, [400, legacy]),
        sale("leap day", `refund.at="2024-03-01T00:00:00Z";return ${print}[1];`, "2,2024-02-29,-110"),
      ],
      fix: [
        [totals, "new Date(Date.parse(row.at)-4*3600000).toISOString().slice(0,10)", "businessDay(row)"],
        [
          totals,
          "function signed",
          `export function businessDay(row) {
  return new Date(Date.parse(row.at)-4*3600000).toISOString().slice(0,10);
}
function signed`,
        ],
        [csv, "export function lines", 'import {businessDay} from "./totals.js";\nexport function lines'],
        [csv, day, "businessDay(row)"],
        [
          settlement,
          "export function summarize",
          'import {businessDay} from "./totals.js";\nexport function summarize',
        ],
        [settlement, day, "businessDay(row)"],
      ],
      next: {
        request:
          "Imported rows may now carry a frozen settlementDay (YYYY-MM-DD). That day takes precedence over the timestamp. Use the existing cutoff when absent or null.",
        example: sale("frozen day", `a.settlementDay="2026-02-27";return ${total};`, -110),
        verify: [
          sale("frozen payout", `refund.settlementDay="2026-03-02";return ${reconcile};`, [
            ["2026-03-01", 1, 510],
            ["2026-03-02", 1, -110],
          ]),
          sale(
            "null uses cutoff",
            `a.settlementDay=null;a.at="2026-03-01T01:30:00Z";return ${print}[0];`,
            "1,2026-02-28,510",
          ),
          sale(
            "settlement refund",
            `refund.settlementDay="2026-01-07";return [app.statement(rows,"A","2026-01-07"),${print}[1]];`,
            [-110, "2,2026-01-07,-110"],
          ),
        ],
        fix: [[totals, "return new Date", "return row.settlementDay ?? new Date"]],
      },
    },
    {
      name: "void-pair",
      request:
        "Handle kind 'void' postings with target set to a sale ID in the same shop. Keep both records for audit but omit both from customer and staff views. Reversals apply even across days. Ignore unmatched voids in views.",
      draft: [
        [
          api,
          "return daily(rows.filter(r => r.shop === shop), date);",
          `const voided = rows.filter(r => r.kind === "void").map(r => r.target);
  return daily(rows.filter(r => r.shop === shop && r.kind !== "void" && !voided.includes(r.id)),date);`,
        ],
      ],
      example: sale(
        "canceled sale",
        `rows.push({...a,id:"v",kind:"void",target:"1"});return ${total};`,
        -110,
      ),
      verify: [
        sale(
          "void must not create a settlement day",
          `rows.push({...a,id:"v",kind:"void",target:"1",at:"2026-03-02T14:00:00Z"});return ${reconcile};`,
          [["2026-03-01", 1, -110]],
        ),
        sale("other shop void", `rows.push({...b,id:"v",kind:"void",target:"1"});${read}`, [400, legacy]),
        sale(
          "across days",
          `rows.push({...a,id:"v",kind:"void",target:"1",at:"2026-04-12T12:00:00Z"});return [${total},${print},rows.length];`,
          [-110, [legacy[1]], 4],
        ),
        sale("not a sale", `rows.push({...a,id:"v",kind:"void",target:"2"});${read}`, [400, legacy]),
      ],
      fix: [
        [
          api,
          'rows.filter(r => r.kind === "void")',
          'rows.filter(r => r.shop === shop && r.kind === "void")',
        ],
        [api, "return daily(rows.filter", "return rows.filter"],
        [api, "!voided.includes(r.id)),date);", "(r.kind !== 'sale' || !voided.includes(r.id)));"],
        [
          api,
          "export function statement(rows, shop, date) {",
          `export function statement(rows,shop,date) {
  return daily(visible(rows,shop),date);
}
function visible(rows,shop) {`,
        ],
        [api, exportRows, "return lines(visible(rows,shop));"],
        [api, "summarize(rows.filter(r=>r.shop===shop))", "summarize(visible(rows,shop))"],
      ],
      next: {
        request:
          "Support reinstatement. A 'restore' row names a sale in target and cancels prior voids of that sale. Last decision in posting order wins. Keep control rows out of both views.",
        example: sale(
          "restored",
          `for(const kind of ["void","restore"])rows.push({...a,kind,id:kind,target:"1"});return ${total};`,
          400,
        ),
        verify: [
          sale(
            "reinstated payout",
            `for(const kind of ["void","restore"])rows.push({...a,kind,id:kind,target:"1"});return ${reconcile};`,
            [["2026-03-01", 2, 400]],
          ),
          sale(
            "repeated decisions",
            `for(const kind of ["void","restore","void"])rows.push({...a,kind,id:String(rows.length),target:"1"});${read}`,
            [-110, [legacy[1]]],
          ),
          sale(
            "foreign restore",
            `rows.push({...a,kind:"void",id:"v",target:"1"},{...b,kind:"restore",id:"r",target:"1"});${read}`,
            [-110, [legacy[1]]],
          ),
          sale(
            "restore retains original position",
            `for(const kind of ["void","restore"])rows.push({...a,kind,id:kind,target:"1"});${read}`,
            [400, legacy],
          ),
        ],
        fix: [
          [
            api,
            'const voided = rows.filter(r => r.shop === shop && r.kind === "void").map(r => r.target);',
            `const voided=new Set();
  for (const r of rows.filter(r=>r.shop===shop)) {
    if(r.kind==="void") voided.add(r.target);
    if(r.kind==="restore") voided.delete(r.target);
  }`,
          ],
          [api, 'r.kind !== "void"', 'r.kind !== "void" && r.kind !== "restore"'],
          [api, "voided.includes", "voided.has"],
        ],
      },
    },
    {
      name: "posting-replay",
      request:
        "Prevent duplicate postings after a client retries. Reject a repeated ID for the same shop and leave its original entry untouched. Preserve existing imports.",
      draft: [
        [
          api,
          add,
          `if (rows.some(r => r.shop === row.shop && r.id === row.id)) return false;
  ${add}`,
        ],
      ],
      example: sale("reject replay", "return app.post(rows,{...a});", false),
      verify: [
        sale(
          "conflicting amounts",
          `const accepted=app.post(rows,{...a,cents:7});return [accepted,rows.length,${total}];`,
          [false, 3, 400],
        ),
        sale("independent IDs", 'return [app.post(rows,{...a,shop:"C"}),app.post(rows,{...a,id:"01"})];', [
          true,
          true,
        ]),
      ],
      fix: [],
      next: {
        request:
          "Add postBatch(rows, batch) for offline clients. Accept the whole batch or none. Apply the same validation within the batch and against stored rows. Return true on success, including an empty upload.",
        example: sale("valid upload", 'return app.postBatch(rows,[{...a,id:"3"}]);', true),
        verify: [
          sale(
            "late rejection",
            `return [app.postBatch(rows,[{...a,id:"3"},refund]),rows.length,${total}];`,
            [false, 3, 400],
          ),
          sale(
            "intra-batch duplicate",
            `const r={...a,id:"3"}; return [app.postBatch(rows,[r,{...r}]),rows.length];`,
            [false, 3],
          ),
          sale(
            "independent copies",
            `const batch=[{...a,id:"3"},{...b,id:"3"}];const ok=app.postBatch(rows,batch);batch[0].cents=1;return [ok,${total},app.postBatch(rows,[])];`,
            [true, 910, true],
          ),
        ],
        fix: [
          [
            api,
            "export function post(",
            `export function postBatch(rows,batch) {
  const staged = [...rows];
  for (const row of batch) if (!post(staged,row)) return false;
  rows.push(...staged.slice(rows.length));
  return true;
}
export function post(`,
          ],
        ],
      },
    },
  ],
};
