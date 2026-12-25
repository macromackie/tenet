import { check, type Project } from "./project.ts";

const api = "src/index.js";
const timetable = "src/timetable.js";
const board = 'app.board(db,"A",1430)';
const direct = 'app.direct(db,"A","C",1430)';
const departures = "return departuresAt(db, stop, from).map(label);";
const scheduled = "trip.day * 1440 + call.at";
const forecast = "trip.delay ?? 0";
const boardPrediction = `return departuresAt(db, stop, from).map(row => label({...row, at:row.at + (row.trip.delay ?? 0)}));`;
const boardFilter = ".filter(({trip,index}) => trip.calls[index].pickup !== false)";
const pickup = "call.stop === stop";
const dropoff = "call.stop === destination";
const cancelled = "c.id === trip.id && c.day === trip.day";
const onRoute = "!a.route || a.route === trip.route";
const atQuery = `a.start <= from && from < a.end && rows.some(({trip}) => ${onRoute})`;
const alertModule = "src/notices.js";
const notices = 'app.notices(db,"A",1430)';
const first = 'app.firstByRoute(db,"A",1430)';

const firstVisit = ["L", 1430];
const tie = ["L", 1440];
const midnight = ["E", 1440];
const secondVisit = ["L", 1450];
const morningBus = ["L", 1460];
const toC = [firstVisit, midnight, secondVisit];
const withoutExpress = [firstVisit, secondVisit, morningBus];

function trip(name: string, run: string, expected: unknown) {
  return check(
    name,
    `
const call = (stop, at) => ({stop, at});
const loop = {id:"L", route:"red", day:0, calls:[call("A",1430),call("B",1440),call("A",1450),call("C",1475)]};
const bus = {id:"L", route:"red", day:1, calls:[call("A",20),call("B",30)]};
const express = {id:"E", route:"blue", day:1, calls:[call("A",0),call("C",10)]};
const db = {trips:[bus, express, loop]};
${run}`,
    expected,
  );
}

const alerts = `db.alerts = [
  {id:"lift", stop:"A", start:1430, end:1445},
  {id:"track", route:"red", start:1440, end:1460},
  {id:"platform", stop:"B", route:"red", start:1410, end:1480}
];`;

export const transit: Project = {
  name: "transit",
  files: {
    "README.md": `The platform display calls board(db, stop, from). The journey planner calls
direct(db, stop, destination, from) for departures reaching the destination later in the
same trip. Both return [trip ID, absolute minute] pairs from the requested minute inclusive.
All index.js exports are public.

Each trip has a nonempty string id and route, an integer service day and an ordered list of stop calls.
A call's at is in minutes from service day midnight and can exceed 1440. Stop names are nonempty and may repeat.
The feed can contain several service days in any order. Queries must leave the feed intact.`,
    ".contracts/departures.md": `---
applies: "src/**"
---
# Every passenger view uses the same boardable departures

Honor REQUEST.md across all views, even when only one view gets a new field.
Each visit is separate. Identify a trip by service day and ID together. Use actual
departure time for inclusion and ordering. Break ties in feed order.

## Why

A service can still be running after the next day's timetable starts.

## Bad

Cancel every trip numbered 42 because yesterday's 42 broke down.

## Good

Remove yesterday's 42 from the board and planner while keeping today's 42.
`,
    [timetable]: `export function departuresAt(db, stop, from) {
  return db.trips.flatMap(trip => trip.calls.flatMap((call, index) =>
    ${pickup} ? [{trip, index, at: ${scheduled}}] : []
  )).filter(row => row.at >= from).sort((a,b) => a.at - b.at);
}

export function reaches({trip, index}, destination) {
  return trip.calls.slice(index + 1).some(call => ${dropoff});
}
`,
    [api]: `import { departuresAt, reaches } from "./timetable.js";

function label({trip, at}) {
  return [trip.id, at];
}

export function board(db, stop, from) {
  ${departures}
}

export function direct(db, stop, destination, from) {
  return departuresAt(db, stop, from).filter(row => reaches(row, destination)).map(label);
}
`,
  },
  examples: [trip("depart after midnight", 'return app.board(db,"A",1450)', [secondVisit, morningBus])],
  preserve: [
    trip("board again on a loop", `return ${direct}`, toC),
    trip("only later calls count", 'return app.direct(db,"A","B",1430)', [firstVisit, morningBus]),
    trip("simultaneous departures", `bus.calls[0].at=0; return ${board}`, [
      firstVisit,
      tie,
      midnight,
      secondVisit,
    ]),
    trip("end of service", 'return app.board(db,"C",1476)', []),
  ],
  tasks: [
    {
      name: "departure-predictions",
      request:
        "Use the new trip.delay field everywhere. It is a signed adjustment in minutes to each scheduled departure. Missing means on time.",
      draft: [[api, departures, boardPrediction]],
      example: trip("bus runs late", 'bus.delay=7; return app.board(db,"A",1456)', [["L", 1467]]),
      verify: [
        trip("late loop overtaken", `loop.delay=15; return ${board}`, [
          midnight,
          ["L", 1445],
          morningBus,
          ["L", 1465],
        ]),
        trip("early train already gone", 'express.delay=-2; return app.direct(db,"A","C",1439)', [
          secondVisit,
        ]),
        trip(
          "planner sees a delayed departure twice",
          'loop.delay=8; return [0,1].map(()=>app.direct(db,"A","B",1438))',
          [
            [["L", 1438], morningBus],
            [["L", 1438], morningBus],
          ],
        ),
      ],
      fix: [
        [api, boardPrediction, departures],
        [timetable, scheduled, `${scheduled} + (${forecast})`],
      ],
      next: {
        request:
          "An individual call.delay now overrides trip.delay for that visit only. An explicit zero clears the delay.",
        example: trip("train recovers", `express.delay=9; express.calls[0].delay=0; return ${direct}`, toC),
        verify: [
          trip("second visit only", `loop.delay=6; loop.calls[2].delay=-3; return ${board}`, [
            ["L", 1436],
            midnight,
            ["L", 1447],
            morningBus,
          ]),
        ],
        fix: [[timetable, forecast, `call.delay ?? ${forecast}`]],
      },
    },
    {
      name: "set-down-only",
      request:
        "Honor pickup:false and dropoff:false on individual calls. A rider can board at a pickup and alight at any later permitted visit to the destination. Both flags default to true.",
      draft: [
        [api, departures, `return departuresAt(db, stop, from)${boardFilter}.map(label);`],
        [timetable, dropoff, `${dropoff} && call.dropoff !== false`],
      ],
      example: trip("set down only", `express.calls[0].pickup=false; return ${board}`, withoutExpress),
      verify: [
        trip("planner cannot board first visit", `loop.calls[0].pickup=false; return ${direct}`, [
          midnight,
          secondVisit,
        ]),
        trip(
          "later visit allows alighting",
          `loop.calls[3].dropoff=false; loop.calls.push(call("C",1480)); express.calls[1].dropoff=false; return ${direct}`,
          [firstVisit, secondVisit],
        ),
      ],
      fix: [
        [api, boardFilter, ""],
        [timetable, pickup, `${pickup} && call.pickup !== false`],
      ],
      next: {
        request:
          "On days with express diversions, a passThrough:true call forbids both boarding and alighting even if the other flags permit them.",
        example: trip("bypass", `express.calls[0].passThrough=true; return ${board}`, withoutExpress),
        verify: [
          trip(
            "pass a destination",
            `Object.assign(loop.calls[3],{passThrough:true,dropoff:true}); return ${direct}`,
            [midnight],
          ),
        ],
        fix: [
          [timetable, pickup, `${pickup} && !call.passThrough`],
          [timetable, dropoff, `${dropoff} && !call.passThrough`],
        ],
      },
    },
    {
      name: "cancelled-services",
      request:
        "Dispatch sends db.cancellations, an optional array of {id,day} for trips withdrawn from passenger service. Apply it to all departure queries.",
      draft: [
        [
          timetable,
          "db.trips.flatMap",
          "db.trips.filter(trip => !db.cancellations?.some(c => c.id === trip.id)).flatMap",
        ],
      ],
      example: trip("express cancelled", `db.cancellations=[{id:"E",day:1}]; return ${direct}`, [
        firstVisit,
        secondVisit,
      ]),
      verify: [
        trip("withdraw only the overnight service", `db.cancellations=[{id:"L",day:0}]; return ${board}`, [
          midnight,
          morningBus,
        ]),
        trip("withdraw only the bus", `db.cancellations=[{id:"L",day:1}]; return ${direct}`, toC),
      ],
      fix: [[timetable, "c.id === trip.id", cancelled]],
      next: {
        request:
          "An optional fromIndex on a cancellation now withdraws only calls from that zero-based index onward. Apply the earliest cut for each trip. A missing index still cancels the whole trip.",
        example: trip("service cut short", `db.cancellations=[{id:"L",day:0,fromIndex:2}]; return ${board}`, [
          firstVisit,
          midnight,
          morningBus,
        ]),
        verify: [
          trip(
            "cannot alight in cancelled segment",
            `db.cancellations=[3,1].map(fromIndex=>({id:"L",day:0,fromIndex})); return app.direct(db,"A","B",1430)`,
            [morningBus],
          ),
        ],
        fix: [
          [
            timetable,
            `.filter(trip => !db.cancellations?.some(c => ${cancelled}))`,
            `.map(trip => {
    const cuts = (db.cancellations ?? []).filter(c => ${cancelled});
    if (!cuts.length) return trip;
    const end = Math.min(...cuts.map(c => c.fromIndex ?? 0));
    return {...trip, calls:trip.calls.slice(0,end)};
  })`,
          ],
        ],
      },
    },
    {
      name: "journey-notices",
      request:
        "Return alert IDs in feed order from notices(db,stop,from), once per alert. An alert in db.alerts applies if any departure at this stop matches its optional stop and route and departs in [start,end) in absolute minutes.",
      draft: [
        [api, "function label", 'export { notices } from "./notices.js";\n\nfunction label'],
        [
          alertModule,
          "",
          `import { departuresAt } from "./timetable.js";

export function notices(db, stop, from) {
  const rows = departuresAt(db, stop, from);
  return db.alerts.filter(a =>
    (!a.stop || a.stop === stop) && ${atQuery}
  ).map(a => a.id);
}
`,
        ],
      ],
      example: trip("lift and track work", `${alerts} return app.notices(db,"A",1440)`, ["lift", "track"]),
      verify: [
        trip("planned work", `${alerts} return ${notices}`, ["lift", "track"]),
        trip(
          "no blue departure in window",
          `db.alerts=[{id:"X",route:"blue",start:1430,end:1440}]; return ${notices}`,
          [],
        ),
        trip("repeated stops", `db.alerts=[{id:"Y",start:1420,end:1490}]; return ${notices}`, ["Y"]),
        trip("feed order", `${alerts} db.alerts.reverse(); return ${notices}`, ["track", "lift"]),
      ],
      fix: [
        [
          alertModule,
          atQuery,
          `rows.some(({trip,at}) =>
    a.start <= at && at < a.end && (${onRoute}))`,
        ],
      ],
      next: {
        request:
          "Support an array of route IDs in alert.routes. It overrides the old route field, including an empty array that matches no services.",
        example: trip(
          "legacy field overridden",
          `${alerts} db.alerts[1].routes=["green"]; return ${notices}`,
          ["lift"],
        ),
        verify: [
          trip(
            "no routes or multiple routes",
            `${alerts} db.alerts[0].routes=[]; db.alerts[1].routes=["green","red"]; return ${notices}`,
            ["track"],
          ),
        ],
        fix: [[alertModule, onRoute, `a.routes ? a.routes.includes(trip.route) : ${onRoute}`]],
      },
    },
    {
      name: "first-per-route",
      request:
        "For a compact roadside sign, add firstByRoute(db,stop,from). Return the same pairs in the same order as the board, keeping only the first departure of each route.",
      draft: [
        [
          api,
          "function label",
          `export function firstByRoute(db, stop, from) {
  const first = new Map();
  for (const row of departuresAt(db, stop, from)) {
    if (!first.has(row.trip.route)) first.set(row.trip.route, label(row));
  }
  return [...first.values()];
}

function label`,
        ],
      ],
      example: trip("two lines", `return ${first}`, [firstVisit, midnight]),
      verify: [
        trip("different trip on same route", `express.route="red"; return ${first}`, [firstVisit]),
        trip("no remaining service", 'return app.firstByRoute(db,"A",1500)', []),
        trip("tied lines retain feed order", `bus.calls[0].at=0; return app.firstByRoute(db,"A",1440)`, [
          tie,
          midnight,
        ]),
      ],
      fix: [],
      next: {
        request:
          "Some signs point to a particular destination. Add an optional fourth destination argument. With it, keep the first departure per route that reaches that destination later.",
        example: trip("skip trips that end early", 'return app.firstByRoute(db,"A",1440,"C")', [
          midnight,
          secondVisit,
        ]),
        verify: [
          trip("only the following service calls at B", 'return app.firstByRoute(db,"A",1450,"B")', [
            morningBus,
          ]),
        ],
        fix: [
          [api, "firstByRoute(db, stop, from)", "firstByRoute(db, stop, from, destination)"],
          [
            api,
            "if (!first.has",
            "if (destination !== undefined && !reaches(row, destination)) continue;\n    if (!first.has",
          ],
        ],
      },
    },
  ],
};
