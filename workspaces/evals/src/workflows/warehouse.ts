import { check, type Project, type Edit } from "./project.ts";

const commands = "src/commands.js";
const state = "src/state.js";
const manifest = "src/manifest.js";
const sync = "src/sync.js";

function replay(name: string, run: string, expected: unknown) {
  return check(
    name,
    `
const seed={A:8,B:3,C:0};
const db=app.open(seed);
const hold=(id,sku,qty)=>({id,type:"hold",sku,qty});
const ship=(id,ref,qty)=>({id,type:"ship",ref,...(qty===undefined?{}:{qty})});
const cancel=(id,ref)=>({id,type:"cancel",ref});
const post=(...events)=>events.map(e=>app.submit(db,e));
const promises=()=>Object.fromEntries(Object.entries(db.holds).map(([id,{sku,qty}])=>[id,{sku,qty}]));
const audit=()=> {
  const copy=app.open(seed,JSON.parse(JSON.stringify(db.log)));
  const view=s=>[
    Object.keys(s.holds).sort().map(id=>[id,s.holds[id].sku,s.holds[id].qty]),
    ["A","B","C"].map(k=>[s.stock[k],app.available(s,k)])
  ];
  return [JSON.stringify(view(copy))===JSON.stringify(view(db)),db.log.map(e=>e.id),app.shipments(db.log)];
};
${run}`,
    expected,
  );
}

const holdA = 'hold("h","A",5)';
const seedHold = `post(${holdA});`;
const mainGuard = "const held = db.holds[e.ref];";
const release = "delete db.holds[e.ref];";
const dispatch = 'if (e.type === "hold")';
const line = 'if (e.type === "ship") rows.push([e.id,h.sku,h.qty]);';
const move = 'const move=(id,ref,sku)=>({id,type:"move",ref,sku});';
const count = 'const count=(id,sku,qty)=>({id,type:"count",sku,qty});';
const shipAll = "db.stock[h.sku] -= h.qty;";

// Insert an event before the existing fallback for commands on an outstanding hold.
function event(type: string, validate: string, apply: string): Edit[] {
  return [
    [
      commands,
      mainGuard,
      `if (e.type === "${type}") { ${validate} }
  ${mainGuard}`,
    ],
    [
      state,
      dispatch,
      `if (e.type === "${type}") { ${apply} return; }
  ${dispatch}`,
    ],
  ];
}

export const warehouse: Project = {
  name: "warehouse",
  files: {
    "README.md": `A warehouse has fixed SKUs. stock is the physical count. available subtracts all
open holds. A hold is addressed by its original command ID until canceled or fully shipped.
Quantities are safe integers in units. Unknown SKUs or invalid commands return false.

The desktop calls submit. Scanners use sync, in input order. IDs are nonempty strings,
including numeric strings. Redelivery of any accepted ID succeeds without another write,
even after reboot or when the payload differs. A rejected ID is free to retry.
Never mutate incoming commands or earlier events. Keep one event per accepted ID.
The persisted format is the original command. New commands must round-trip through JSON.
Backup restore uses open(seed,log). A carrier consumes shipments(log) independently,
one [shipment ID, SKU, units] row per physical shipment in posting order.
All public exports in index.js are used externally.`,
    ".contracts/replay.md": `---
applies: "src/**"
---
# A restart changes nothing

The scanner, the desktop, a fresh replay and the carrier must agree on what moved.
Reject a command before changing anything if it would leave negative availability.
A rejected operation cannot change what an old log reader sees, even transiently.

## Why

A late scanner upload once created a second label for stock already on the truck.

## Bad

Adjust the balance live but rebuild from the original amount after restart.

## Good

Record a command once and replay its effect on both inventory and labels.
`,
    "src/index.js": `export {open,available} from "./state.js";
export {submit} from "./commands.js";
export {sync} from "./sync.js";
export {shipments} from "./manifest.js";
`,
    [state]: `export function open(seed,log=[]) {
  const db={stock:{...seed},holds:{},log:log.map(e=>({...e}))};
  for (const e of db.log) apply(db,e);
  return db;
}
export function available(db,sku) {
  return db.stock[sku]-Object.values(db.holds)
    .filter(h=>h.sku===sku).reduce((n,h)=>n+h.qty,0);
}
export function apply(db,e) {
  ${dispatch} {
    db.holds[e.id]={sku:e.sku,qty:e.qty};
    return;
  }
  const h=db.holds[e.ref];
  if (e.type === "ship") ${shipAll}
  ${release}
}
`,
    [commands]: `import {apply,available} from "./state.js";

function valid(db,e) {
  if (e.type === "hold")
    return Number.isSafeInteger(e.qty) && e.qty>0 && available(db,e.sku)>=e.qty;
  ${mainGuard}
  return !!held && (e.type === "ship" || e.type === "cancel");
}

export function submit(db,e) {
  if (db.log.some(prev=>prev.id===e.id)) return true;
  if (!valid(db,e)) return false;
  apply(db,e);
  db.log.push({...e});
  return true;
}
`,
    [sync]: `import {submit} from "./commands.js";

// A disconnected scanner buffers commands until the next dock.
export function sync(db,events) {
  return events.map(e=>submit(db,e));
}
`,
    // The carrier replays the log independently. The draft deliberately fixes only inventory.
    [manifest]: `export function shipments(log) {
  const active=new Map();
  const rows=[];
  for (const e of log) {
    if (e.type==="hold") {
      active.set(e.id,{...e});
      continue;
    }
    const h=active.get(e.ref);
    ${line}
    active.delete(e.ref);
  }
  return rows;
}
`,
  },
  examples: [replay("available to promise", seedHold + 'return app.available(db,"A");', 3)],
  preserve: [
    replay(
      "redelivery after reboot",
      `const old=[${holdA},ship("s","h")];const restored=app.open(seed,old);
const status=app.sync(restored,[hold("h","B",1),ship("s","h"),cancel("z","h")]);
return [status,restored.stock,restored.holds,restored.log,app.shipments(old)];`,
      [
        [true, true, false],
        { A: 3, B: 3, C: 0 },
        {},
        [
          { id: "h", type: "hold", sku: "A", qty: 5 },
          { id: "s", type: "ship", ref: "h" },
        ],
        [["s", "A", 5]],
      ],
    ),
    replay(
      "an invalid event does not reserve an ID",
      `const h=hold("r","B",2);
const status=app.sync(db,[hold("r","B",4),h,cancel("c","r"),${holdA}]);h.qty=9;
return [status,db.log[0].qty,promises(),audit()];`,
      [[false, true, true, true], 2, { h: { sku: "A", qty: 5 } }, [true, ["r", "c", "h"], []]],
    ),
  ],
  tasks: [
    {
      name: "partial-shipment",
      request:
        "Let a scanner ship part of a hold by specifying qty. The unshipped units stay reserved under the original ID. Old commands without qty still ship the remainder.",
      draft: [
        [
          commands,
          mainGuard,
          `${mainGuard}
  if (e.type==="ship" && e.qty!==undefined) return !!held && e.qty>0 && e.qty<=held.qty;`,
        ],
        [
          state,
          shipAll,
          `{
    const sent=e.qty ?? h.qty;
    db.stock[h.sku]-=sent;
    h.qty-=sent;
    if (h.qty>0) return;
  }`,
        ],
      ],
      example: replay(
        "one carton",
        seedHold + 'post(ship("s","h",2));return [db.stock.A,db.holds.h.qty];',
        [6, 3],
      ),
      verify: [
        replay(
          "two pickups then close",
          seedHold +
            `const res=app.sync(db,[ship("p","h",1),ship("p","h",1),ship("q","h",2),ship("r","h")]);
return [res,db.stock.A,promises(),audit()];`,
          [
            [true, true, true, true],
            3,
            {},
            [
              true,
              ["h", "p", "q", "r"],
              [
                ["p", "A", 1],
                ["q", "A", 2],
                ["r", "A", 2],
              ],
            ],
          ],
        ),
        replay(
          "invalid units",
          seedHold + `return [0,-1,6,1.5,"2",null].map(qty=>app.submit(db,ship("p","h",qty)));`,
          Array(6).fill(false),
        ),
        replay(
          "pick then release",
          seedHold + `post(ship("p","h",2),cancel("r","h"));return [app.available(db,"A"),audit()];`,
          [6, [true, ["h", "p", "r"], [["p", "A", 2]]]],
        ),
      ],
      fix: [
        [commands, "return !!held && e.qty>0", "return !!held && Number.isSafeInteger(e.qty) && e.qty>0"],
        [
          manifest,
          line,
          `if (e.type === "ship") {
      const sent=e.qty ?? h.qty;
      rows.push([e.id,h.sku,sent]);
      h.qty-=sent;
      if (h.qty>0) continue;
    }`,
        ],
      ],
      next: {
        request:
          "Add a 'return' event whose ref is a shipment ID. Restore that shipment’s units to stock once, without reopening the hold or retracting the label. This includes shipments from old scanners.",
        example: replay(
          "one return",
          seedHold + `post(ship("s","h",2),{type:"return",id:"r",ref:"s"});return db.stock.A;`,
          8,
        ),
        verify: [
          replay(
            "return only the implicit remainder",
            seedHold +
              `const r={type:"return",id:"r",ref:"s"};
const status=post(ship("p","h",1),ship("s","h"),r,r,{...r,id:"again"});
return [status,db.stock.A,promises(),audit()];`,
            [
              [true, true, true, true, false],
              7,
              {},
              [
                true,
                ["h", "p", "s", "r"],
                [
                  ["p", "A", 1],
                  ["s", "A", 4],
                ],
              ],
            ],
          ),
          replay(
            "return while still reserved",
            seedHold +
              `post(ship("p","h",1),{id:"r",type:"return",ref:"p"});return [promises(),app.available(db,"A"),audit()];`,
            [{ h: { sku: "A", qty: 4 } }, 4, [true, ["h", "p", "r"], [["p", "A", 1]]]],
          ),
          replay("no such shipment", seedHold + 'return post({type:"return",id:"r",ref:"h"});', [false]),
        ],
        fix: [
          [state, "export function open", 'import {shipments} from "./manifest.js";\nexport function open'],
          ...event(
            "return",
            `return db.log.some(s=>s.type==="ship" && s.id===e.ref) && !db.log.some(r=>r.type==="return" && r.ref===e.ref);`,
            `const [,sku,n]=shipments(db.log).find(([id])=>id===e.ref); db.stock[sku]+=n;`,
          ),
        ],
      },
    },
    {
      name: "substitute-stock",
      request:
        "Allow 'move' with ref and sku to substitute a different SKU on an open hold. Preserve the ID and units, reject identical or unavailable alternatives, and keep physical stock unchanged until shipping.",
      draft: [
        ...event(
          "move",
          `const h=db.holds[e.ref];return h && h.sku!==e.sku && db.stock[e.sku]>=h.qty;`,
          "db.holds[e.ref].sku=e.sku;",
        ),
        [
          manifest,
          line,
          `if(e.type==="move") h.sku=e.sku;
    ${line}`,
        ],
      ],
      example: replay(
        "alternate SKU",
        'post(hold("h","A",2),{id:"m",type:"move",ref:"h",sku:"B"});return db.holds.h.sku;',
        "B",
      ),
      verify: [
        replay(
          "promised units are unavailable",
          move +
            `return post(hold("a","A",2),hold("b","B",2),move("m","a","B"),cancel("c","b"),move("m","a","B"));`,
          [true, true, false, true, true],
        ),
        replay(
          "label after a round trip",
          move +
            `post(hold("a","A",3),move("m","a","B"),move("n","a","A"),ship("s","a"));return [db.stock,audit()];`,
          [{ A: 5, B: 3, C: 0 }, [true, ["a", "m", "n", "s"], [["s", "A", 3]]]],
        ),
        replay(
          "offline substitution",
          move + `app.sync(db,[hold("a","A",2),move("m","a","B"),ship("s","a")]);return audit();`,
          [true, ["a", "m", "s"], [["s", "B", 2]]],
        ),
      ],
      fix: [
        [commands, "db.stock[e.sku]", "available(db,e.sku)"],
        [manifest, 'if(e.type==="move") h.sku=e.sku;', 'if(e.type==="move") {h.sku=e.sku;continue;}'],
      ],
      next: {
        request:
          "Add 'swap' with ref and other naming two open holds on distinct SKUs. Atomically exchange SKUs, keeping the quantity on each hold. Both resulting promises must fit.",
        example: replay(
          "swap",
          `post(hold("a","A",2),hold("b","B",3),{id:"s",type:"swap",ref:"a",other:"b"});return db.holds.a.sku;`,
          "B",
        ),
        verify: [
          replay(
            "no spare capacity during swap",
            `post(hold("a","A",3),hold("b","B",2),{id:"s",type:"swap",ref:"a",other:"b"},ship("x","b"),ship("y","a"));return [db.stock,audit()];`,
            [
              { A: 6, B: 0, C: 0 },
              [
                true,
                ["a", "b", "s", "x", "y"],
                [
                  ["x", "A", 2],
                  ["y", "B", 3],
                ],
              ],
            ],
          ),
          replay(
            "unrelated promises survive",
            `post(hold("a","A",3),hold("b","B",2),hold("c","B",1));return [post({id:"s",type:"swap",ref:"a",other:"b"}),db.holds.a.sku,audit()];`,
            [[false], "A", [true, ["a", "b", "c"], []]],
          ),
        ],
        fix: [
          ...event(
            "swap",
            `const a=db.holds[e.ref], b=db.holds[e.other];
    return !!a && !!b && a.sku!==b.sku && available(db,a.sku)+a.qty>=b.qty && available(db,b.sku)+b.qty>=a.qty;`,
            `const a=db.holds[e.ref],b=db.holds[e.other]; [a.sku,b.sku]=[b.sku,a.sku];`,
          ),
          [
            manifest,
            line,
            `if(e.type==="swap"){const b=active.get(e.other);[h.sku,b.sku]=[b.sku,h.sku];continue;}
    ${line}`,
          ],
        ],
      },
    },
    {
      name: "cycle-count",
      request:
        "Add a 'count' command with sku and qty for a physical stocktake. Allow zero, but reject counts below outstanding reservations. Honor counts during backup restore.",
      draft: event("count", `return e.qty>=0 && e.qty>=available(db,e.sku);`, "db.stock[e.sku]=e.qty;"),
      example: replay("count surplus", count + 'post(count("x","A",10));return db.stock.A;', 10),
      verify: [
        replay(
          "count down to committed quantity",
          count +
            seedHold +
            `const status=post(hold("k","A",2),count("x","A",6),count("x","A",7),count("y","B",0));return [status,db.stock,audit()];`,
          [[true, false, true, true], { A: 7, B: 0, C: 0 }, [true, ["h", "k", "x", "y"], []]],
        ),
        replay(
          "damaged scanner record",
          count + `return post(count("1","A",9.5),count("2","C",-1),count("3","D",9));`,
          [false, false, false],
        ),
      ],
      fix: [
        [
          commands,
          "e.qty>=0 && e.qty>=available(db,e.sku)",
          "Number.isSafeInteger(e.qty) && e.qty>=0 && e.qty>=db.stock[e.sku]-available(db,e.sku)",
        ],
      ],
      next: {
        request:
          "A supervisor can send count with force:true to resolve a shortage. Cancel whole holds on that SKU, newest reservations first, just until the rest fit. Persist only the count event. Keep strict validation otherwise.",
        example: replay(
          "one forced release",
          count + seedHold + `post({...count("x","A",4),force:true});return db.holds;`,
          {},
        ),
        verify: [
          replay(
            "latest by posting order",
            count +
              `post(hold("9","A",3),hold("other","B",1),hold("2","A",1),hold("11","A",3),{...count("x","A",3),force:true});return [promises(),db.stock.A,audit()];`,
            [
              { "9": { sku: "A", qty: 3 }, other: { sku: "B", qty: 1 } },
              3,
              [true, ["9", "other", "2", "11", "x"], []],
            ],
          ),
          replay(
            "no cancellation after replay boundary",
            count +
              `post(hold("early","A",3),hold("late","A",2),{...count("x","A",4),force:true},hold("last","A",1),ship("s","early"));return [promises(),audit()];`,
            [{ last: { sku: "A", qty: 1 } }, [true, ["early", "late", "x", "last", "s"], [["s", "A", 3]]]],
          ),
          replay(
            "force only overrides shortage",
            count + `return post({...count("x","B",-1),force:true},{...count("y","Z",0),force:true});`,
            [false, false],
          ),
        ],
        fix: [
          [
            commands,
            "e.qty>=db.stock[e.sku]-available(db,e.sku)",
            "Object.hasOwn(db.stock,e.sku) && (e.force===true || e.qty>=db.stock[e.sku]-available(db,e.sku))",
          ],
          [
            state,
            "db.stock[e.sku]=e.qty;",
            `db.stock[e.sku]=e.qty;
    if(e.force) for(const op of [...db.log].reverse()){
      if(available(db,e.sku)>=0)break;
      if(op.type==="hold" && db.holds[op.id]?.sku===e.sku)delete db.holds[op.id];
    }`,
          ],
        ],
      },
    },
    {
      name: "atomic-dock",
      request:
        "Add sync(db, events, {atomic:true}) for coupled scanner operations. Report one boolean per input. On any rejection, reject the whole upload and leave the warehouse untouched. Preserve ordinary sync.",
      draft: [
        [
          sync,
          "function sync(db,events) {",
          `function sync(db,events,options={}) {
  if (options.atomic) {
    const staged={...db,log:[...db.log]};
    const results=events.map(e=>submit(staged,e));
    if (results.every(Boolean)) Object.assign(db,staged);
    else return events.map(()=>false);
    return results;
  }`,
        ],
      ],
      example: replay("failed upload", `return app.sync(db,[${holdA},hold("b","A",5)],{atomic:true});`, [
        false,
        false,
      ]),
      verify: [
        replay(
          "rollback after a shipment",
          seedHold +
            `const stock=db.stock, holds=db.holds, log=db.log;
const status=app.sync(db,[ship("s","h"),cancel("k","missing")],{atomic:true});
return [status,stock.A,holds.h?.qty,log.length,db.stock.A,db.holds.h?.qty,audit()];`,
          [[false, false], 8, 5, 1, 8, 5, [true, ["h"], []]],
        ),
        replay(
          "retry a rejected upload",
          `const h=${holdA};app.sync(db,[h,hold("b","A",4)],{atomic:true});
const status=app.sync(db,[h,ship("s","h"),ship("s","h")],{atomic:true});h.qty=7;return [status,db.stock.A,db.log[0].qty,audit()];`,
          [[true, true, true], 3, 5, [true, ["h", "s"], [["s", "A", 5]]]],
        ),
      ],
      fix: [[sync, "{...db,log:[...db.log]}", "JSON.parse(JSON.stringify(db))"]],
      next: {
        request:
          "Add sync(db, events, {preview:true}) to show the statuses the real upload would return, including atomic mode. Leave live data and any references readers hold untouched.",
        example: replay(
          "preview",
          `const result=app.sync(db,[${holdA}],{preview:true});return [result,db.log];`,
          [[true], []],
        ),
        verify: [
          replay(
            "preview independent commands",
            seedHold +
              `const result=app.sync(db,[ship("s","h"),cancel("k","h"),hold("x","A",3)],{preview:true});return [result,db.stock,promises(),audit()];`,
            [[true, false, true], { A: 8, B: 3, C: 0 }, { h: { sku: "A", qty: 5 } }, [true, ["h"], []]],
          ),
          replay(
            "preview atomic rejection",
            `return app.sync(db,[${holdA},hold("b","A",4)],{preview:true,atomic:true});`,
            [false, false],
          ),
          replay(
            "preview valid atomic upload",
            seedHold +
              `const log=db.log;const result=app.sync(db,[ship("s","h"),hold("b","A",3)],{preview:true,atomic:true});return [result,log.length,db.stock.A,audit()];`,
            [[true, true], 1, 8, [true, ["h"], []]],
          ),
        ],
        fix: [
          [
            sync,
            "if (options.atomic)",
            `if(options.preview) db=JSON.parse(JSON.stringify(db));
  if (options.atomic)`,
          ],
        ],
      },
    },
  ],
};
