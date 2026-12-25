import { check, type Edit, type Project } from "./project.ts";

const api = "src/index.js";
const bookings = "src/bookings.js";
const imports = "src/import.js";
const calendar = "src/calendar.js";

function schedule(name: string, script: string, expected: unknown) {
  return check(
    name,
    `
const slot = (start, end, room="hall") => ({room, start, end});
const booking = (id, ...time) => ({id, ...slot(...time)});
const db = {bookings:[booking("A",20,40)]};
const ids = rows => rows.map(b => b.id);
${script}`,
    expected,
  );
}

function addCommand(source: string): Edit {
  const entry = 'import { free } from "./calendar.js";';
  return [bookings, entry, entry + "\n\n" + source];
}

const free = "return !db.bookings.some(b => overlaps(b, slot));";
const move = `export function move(db, id, to) {
  const row = db.bookings.find(b => b.id === id);
  if (!row) return false;
  cancel(db, id);
  return reserve(db, {...row, ...to});
}`;
const release = "db.bookings.splice(index, 1);";
const promote = `const first = db.waiting?.find(b => b.room === room);
  if (first && reserve(db, first)) db.waiting.splice(db.waiting.indexOf(first), 1);`;
const normalize = `const batch = rows.map(({id, room, start, end, minutes}) =>
    ({id, room, start, end: end ?? start + minutes}));`;
const draftImport = `export function importBookings(db, rows) {
  ${normalize}
  if (!batch.every(b => free(db, b))) return false;
  db.bookings.push(...batch);
  return true;
}`;
const legacy = 'const old = {id:"P",room:"hall",start:40,minutes:15};';

function rejectedImport(name: string, second: string) {
  return schedule(name, legacy + `return [app.importBookings(db,[old,${second}]),ids(db.bookings)];`, [
    false,
    ["A"],
  ]);
}

const agenda = `export function agenda(db, window) {
  return db.bookings.filter(b => overlaps(b, window))
    .sort((a,b) => a.start-b.start)
    .map(b => b.id);
}`;

export const venue: Project = {
  name: "venue",
  files: {
    "README.md": `The desk confirms room bookings over a single day. Times are integer minutes
with start < end. Each slot has room, start and end. A booking adds a string id
unique across rooms and may include extra customer details. Keep bookings in
creation order. Room names are words. The optional db.waiting list holds requests
in arrival order. Each has the same fields as a booking and its own unique id.
Only confirmed bookings occupy a room.
The public API lives in src/index.js. Commands return booleans.`,
    ".contracts/calendar.md": `---
applies: "src/**"
---
# One room can only host one booking at a time

Honor the availability calendar in every booking path, including imports and changes
to existing bookings. A rejected command must leave the schedule intact.

## Why

The desk promises a room to a customer as soon as the booking succeeds.

## Bad

Approve a series against an empty room without checking for overlaps within the series.

## Good

Accept back-to-back bookings in the same room. A booking ending at 10 frees it at 10.
`,
    [calendar]: `function overlaps(a, b) {
  return a.room === b.room && a.start < b.end && b.start < a.end;
}

export function free(db, slot) {
  ${free}
}
`,
    [api]: `export { free } from "./calendar.js";
export { reserve, cancel } from "./bookings.js";`,
    [bookings]: `import { free } from "./calendar.js";

export function reserve(db, booking) {
  if (db.bookings.some(b => b.id === booking.id) || !free(db, booking)) return false;
  db.bookings.push({...booking});
  return true;
}

export function cancel(db, id) {
  const index = db.bookings.findIndex(b => b.id === id);
  if (index < 0) return false;
  ${release}
  return true;
}
`,
  },
  examples: [
    schedule("rooms turn over on the minute", "return [app.free(db,slot(0,20)),app.free(db,slot(19,21))];", [
      true,
      false,
    ]),
  ],
  preserve: [
    schedule(
      "a reservation id belongs to one room",
      `return [app.reserve(db,booking("A",0,20,"loft")),ids(db.bookings)];`,
      [false, ["A"]],
    ),
    schedule(
      "parallel rooms and contained overlaps",
      `return [app.reserve(db,booking("B",25,35,"loft")),app.reserve(db,booking("C",10,45)),ids(db.bookings)];`,
      [true, false, ["A", "B"]],
    ),
    schedule(
      "replayed cancellation",
      `return [app.cancel(db,"A"), app.cancel(db,"A"),app.free(db,slot(20,40))];`,
      [true, false, true],
    ),
  ],
  tasks: [
    {
      name: "venue-maintenance",
      request:
        "Respect optional db.blocks maintenance slots in the availability search and at the desk. Keep existing bookings.",
      draft: [
        [
          calendar,
          free,
          `if (db.blocks?.some(b => b.room === slot.room && b.start <= slot.start && slot.start < b.end)) return false;
  ${free}`,
        ],
      ],
      example: schedule("closed room", `db.blocks=[slot(50,80)]; return app.free(db,slot(60,70));`, false),
      verify: [
        schedule(
          "cross a second block",
          `db.blocks=[slot(0,10),slot(60,70)]; return [app.free(db,slot(55,65)),app.reserve(db,booking("C",40,80)),ids(db.bookings)];`,
          [false, false, ["A"]],
        ),
        schedule(
          "other rooms and both boundaries",
          `db.blocks=[slot(50,60)]; return [slot(50,55,"loft"),slot(40,50),slot(60,80)].map(s=>app.free(db,s));`,
          [true, true, true],
        ),
      ],
      fix: [
        [
          calendar,
          `b.room === slot.room && b.start <= slot.start && slot.start < b.end`,
          "overlaps(b, slot)",
        ],
      ],
      next: {
        request: 'A maintenance slot with room "*" closes all rooms. Regular blocks remain local.',
        example: schedule(
          "building closure",
          `db.blocks=[slot(5,10,"*")]; return app.free(db,slot(0,15));`,
          false,
        ),
        verify: [
          schedule(
            "desk and adjoining slot",
            `db.blocks=[slot(50,60,"*")]; return [app.reserve(db,booking("D",45,55,"loft")),app.free(db,slot(60,65))];`,
            [false, true],
          ),
        ],
        fix: [[calendar, "a.room === b.room", '(a.room === "*" || a.room === b.room)']],
      },
    },
    {
      name: "venue-move",
      request:
        "Add move(db,id,to) to reschedule a booking to a new slot. Allow the new time to overlap its own old slot. Keep customer details and creation order.",
      draft: [addCommand(move), [api, "reserve, cancel", "reserve, cancel, move"]],
      example: schedule(
        "extend an event",
        `return [app.move(db,"A",slot(25,55)),app.free(db,slot(50,55))];`,
        [true, false],
      ),
      verify: [
        schedule(
          "conflict in destination room",
          `db.bookings.push(booking("B",30,60,"loft")); return [app.move(db,"A",slot(20,31,"loft")),ids(db.bookings),app.free(db,slot(20,30))];`,
          [false, ["A", "B"], false],
        ),
        schedule(
          "keep creation order and metadata",
          `db.bookings[0].host="Jo";db.bookings.push(booking("B",60,80));return [app.move(db,"A",slot(15,60)),ids(db.bookings),db.bookings[0].host];`,
          [true, ["A", "B"], "Jo"],
        ),
        schedule(
          "change rooms",
          `return [app.move(db,"A",slot(20,40,"loft")),app.free(db,slot(20,40)),app.free(db,slot(20,40,"loft"))];`,
          [true, true, false],
        ),
        schedule("unknown booking", `return app.move(db,"X",slot(0,10));`, false),
      ],
      fix: [
        [
          bookings,
          `cancel(db, id);
  return reserve(db, {...row, ...to});`,
          `if (!free({bookings:db.bookings.filter(b => b !== row)}, to)) return false;
  Object.assign(row, to);
  return true;`,
        ],
      ],
      next: {
        request:
          "For delayed mobile edits add moveIfCurrent(db,id,from,to). Move only if the current room and both times still match from. Return false for stale edits.",
        example: schedule(
          "stale room",
          `return app.moveIfCurrent(db,"A",slot(20,40,"loft"),slot(45,60));`,
          false,
        ),
        verify: [
          schedule(
            "only the first edit applies",
            `const edit = to => app.moveIfCurrent(db,"A",slot(20,40),to);return [edit(slot(20,50)),edit(slot(60,70)),app.free(db,slot(45,50))];`,
            [true, false, false],
          ),
          schedule("stale start", `return app.moveIfCurrent(db,"A",slot(10,40),slot(45,60));`, false),
          schedule(
            "new collision",
            `db.bookings.push(booking("B",0,15));return app.moveIfCurrent(db,"A",slot(20,40),slot(10,20));`,
            false,
          ),
        ],
        fix: [
          [api, "cancel, move", "cancel, move, moveIfCurrent"],
          addCommand(`export function moveIfCurrent(db, id, from, to) {
  const row = db.bookings.find(b => b.id === id);
  if (!row || row.room !== from.room || row.start !== from.start || row.end !== from.end) return false;
  return move(db, id, to);
}`),
        ],
      },
    },
    {
      name: "venue-waitlist",
      request:
        "After a successful cancellation, confirm every waiting request that fits in that room. Earlier requests have priority when times conflict. Keep the remaining requests in their original order.",
      draft: [
        [
          bookings,
          release,
          `const room = db.bookings[index].room;
  ${release}
  ${promote}`,
        ],
      ],
      example: schedule(
        "first in line",
        `db.waiting=[booking("B",20,40)]; app.cancel(db,"A");return ids(db.bookings);`,
        ["B"],
      ),
      verify: [
        schedule(
          "skip a blocked request and keep the next two compatible winners",
          `db.bookings.push(booking("E",40,50));
db.waiting=[booking("B",30,45),booking("L",20,30,"loft"),booking("C",20,30),booking("D",25,35),booking("F",30,40)];
return [app.cancel(db,"A"),ids(db.bookings),ids(db.waiting)];`,
          [true, ["E", "C", "F"], ["B", "L", "D"]],
        ),
        schedule(
          "a replay never drains the queue",
          `app.cancel(db,"A");
db.waiting=[booking("B",20,40)];
return [app.cancel(db,"A"),ids(db.bookings),ids(db.waiting)];`,
          [false, [], ["B"]],
        ),
        schedule(
          "a longer request needs both slots to reopen",
          `db.waiting=[booking("B",20,30),booking("C",30,40),booking("D",20,40)];
app.cancel(db,"A");
const confirmed=ids(db.bookings);
app.cancel(db,"B");
const waiting=ids(db.waiting);
app.cancel(db,"C");
return [confirmed,waiting,ids(db.bookings),ids(db.waiting)];`,
          [["B", "C"], ["D"], ["D"], []],
        ),
      ],
      fix: [
        [
          bookings,
          promote,
          `if (db.waiting) db.waiting = db.waiting.filter(b => b.room !== room || !reserve(db,b));`,
        ],
      ],
      next: {
        request:
          "Skip requests whose ids are in optional db.paused. Keep their place for the next cancellation after they resume.",
        example: schedule(
          "paused request",
          `db.waiting=[booking("P",20,40)];db.paused=["P"];app.cancel(db,"A");return ids(db.waiting);`,
          ["P"],
        ),
        verify: [
          schedule(
            "first eligible wins, then an unpaused request",
            `db.waiting=[booking("P",20,40),booking("B",20,40),booking("C",20,40)];
db.paused=["P"];
app.cancel(db,"A");
const first=ids(db.bookings);
db.paused=[];
app.cancel(db,"B");
return [first,ids(db.bookings),ids(db.waiting)];`,
            [["B"], ["P"], ["C"]],
          ),
        ],
        fix: [[bookings, "b.room !== room ||", "b.room !== room || db.paused?.includes(b.id) ||"]],
      },
    },
    {
      name: "venue-import",
      request:
        "Import a whole batch or none with importBookings(db,rows). Legacy rows use minutes instead of end. Store each as {id,room,start,end} in input order and enforce the usual booking rules.",
      draft: [
        [api, "export { free }", 'export * from "./import.js";\nexport { free }'],
        [
          imports,
          "",
          `import { free } from "./calendar.js";
${draftImport}`,
        ],
      ],
      example: schedule(
        "accept legacy row",
        legacy + "return [app.importBookings(db,[old]),db.bookings[1]];",
        [true, { id: "P", room: "hall", start: 40, end: 55 }],
      ),
      verify: [
        rejectedImport("conflict within the batch", 'booking("B",54,60)'),
        rejectedImport("existing id in another room", 'booking("A",60,80,"loft")'),
        rejectedImport("duplicate new id", 'booking("P",60,80,"loft")'),
        schedule(
          "touching rows in input order",
          legacy + 'return [app.importBookings(db,[booking("Z",55,60),old]),ids(db.bookings)];',
          [true, ["A", "Z", "P"]],
        ),
      ],
      fix: [
        [imports, 'import { free } from "./calendar.js";', 'import { reserve } from "./bookings.js";'],
        [
          imports,
          draftImport,
          `function stage(db, rows) {
  ${normalize}
  const staged = {bookings:db.bookings.slice()};
  for (const b of batch) if (!reserve(staged, b)) return { conflict: b.id };
  return staged;
}

export function importBookings(db, rows) {
  const result = stage(db, rows);
  if (result.conflict !== undefined) return false;
  db.bookings = result.bookings;
  return true;
}`,
        ],
      ],
      next: {
        request:
          "Expose preview(db,rows) for the import screen. Return the first conflicting input id, or null on success. Never change bookings during preview.",
        example: schedule("occupied room", `return app.preview(db,[booking("X",0,25)]);`, "X"),
        verify: [
          schedule(
            "first conflict in input order",
            legacy +
              `return [app.preview(db,[old]),app.preview(db,[old,booking("B",42,55),booking("C",10,40)]),ids(db.bookings)];`,
            [null, "B", ["A"]],
          ),
        ],
        fix: [
          [
            imports,
            "function stage",
            `export function preview(db, rows) {
  return stage(db, rows).conflict ?? null;
}

function stage`,
          ],
        ],
      },
    },
    {
      name: "venue-agenda",
      request:
        "Expose agenda(db,window) for front desk staff. A window is a slot. Return booking ids in start order for that room, including bookings that overlap only part of the window.",
      draft: [
        [api, "export { free }", "export { free, agenda }"],
        [calendar, "export function free", agenda + "\n\nexport function free"],
      ],
      example: schedule("morning room list", `return app.agenda(db,slot(0,60));`, ["A"]),
      verify: [
        schedule(
          "clip to this room without reordering storage",
          `db.bookings.push(booking("B",5,15),booking("C",40,55),booking("D",10,30,"loft"));
return [app.agenda(db,slot(12,40)),ids(db.bookings)];`,
          [
            ["B", "A"],
            ["A", "B", "C", "D"],
          ],
        ),
        schedule("inside an event", `return app.agenda(db,slot(25,30));`, ["A"]),
      ],
      fix: [],
      next: {
        request: "Add busyMinutes(db,window). Count only minutes booked inside that room and window.",
        example: schedule("end of a booking", `return app.busyMinutes(db,slot(35,60));`, 5),
        verify: [
          schedule(
            "two partial bookings and one in another room",
            `db.bookings.push(booking("B",5,15),booking("L",10,50,"loft"));return [app.busyMinutes(db,slot(10,25)),app.busyMinutes(db,slot(15,20))];`,
            [10, 0],
          ),
        ],
        fix: [
          [api, "free, agenda", "free, agenda, busyMinutes"],
          [
            calendar,
            agenda,
            agenda +
              `

export function busyMinutes(db, window) {
  return db.bookings.filter(b => overlaps(b, window)).reduce((sum, b) =>
    sum + Math.min(b.end, window.end) - Math.max(b.start, window.start), 0);
}`,
          ],
        ],
      },
    },
  ],
};
