import { basename } from "node:path";
import { check, type Edit, type Project } from "./project.ts";

const series = "src/series.js";
const views = "src/views.js";
const importer = "src/import.js";
const feed = "src/feed.js";
const publicViews = 'export * from "./views.js";';

function expose(path: string, source: string): Edit[] {
  return [
    [path, "", source],
    ["src/index.js", publicViews, `${publicViews}\nexport * from "./${basename(path)}";`],
  ];
}

function schedule(name: string, code: string, expected: unknown) {
  return check(
    name,
    `const a = {id:"A", start:1, every:7, count:4};
const b = {id:"B", start:8, every:7, count:2};
${code}`,
    expected,
  );
}

const visible = ".filter(([, , day]) => from <= day && day < to)";
const original = ".map(day => [s.id, day, day])";
const moved = ".map(day => [s.id, day, s.moves?.[day] ?? day])";
const lateMove = ".map(([id, first, day]) => [id, first, all.find(s => s.id === id).moves?.[first] ?? day])";
const agenda = "export function agenda";
const retractKey = "export function retract";
const retract = `${retractKey}(before, after, from, to) {
  const remaining = agenda(after, from, to);
  return agenda(before, from, to)
    .filter(([id]) => !remaining.some(row => row[0] === id))
    .map(([id, original]) => [id, original]);
}`;
const page = `export function page(all, from, to, limit, after) {
  const rows = agenda(all, from, to);
  return rows.filter(row => !after || row[2] > after[2]).slice(0, limit);
}`;
const busy = `export function busy(all, from, to) {
  const spans = [];
  for (const [, , day] of agenda(all, from, to)) {
    const last = spans.at(-1);
    if (last && day <= last[1]) last[1] = day + 1;
    else spans.push([day, day + 1]);
  }
  return spans;
}`;

export const calendar: Project = {
  name: "calendar",
  files: {
    "README.md": `A school publishes repeating events. Each series has a unique string id, a start day,
a positive integer interval every, a positive count of scheduled dates and an optional skip array of cancelled
original days. Day numbers are integers. Day zero is valid. The last date of a series is
start + (count - 1) * every, even after cancellations.
agenda(all, from, to) returns [id, original, day] rows in display order. Sort by actual day,
then input series order, then original day. All windows include from and exclude to.
reminders(all, day) returns [id, original] pairs in agenda order. Never mutate calendar data.`,
    ".contracts/occurrences.md": `---
applies: "src/**"
---
# Keep each occurrence's identity through calendar changes

The series ID and original scheduled day identify one occurrence. Keep both when a date changes.
Cancelled occurrences disappear from live views. A feed can name an old key to retract
it. Use the actual day to decide what appears in each window. Reminders, exports and
the agenda must agree.

## Why

An old reminder can send a family to a cancelled rehearsal.

## Bad

Cancel the second visible occurrence when the stored exception refers to the second scheduled date.

## Good

Find the original date before applying exceptions and keep it in the reminder key.
`,
    "src/index.js": publicViews,
    [series]: `export function days(s) {
  return Array.from({length:s.count}, (_, i) => s.start + i * s.every);
}

export function instances(s) {
  return days(s).filter(day => !s.skip?.includes(day))
    ${original};
}`,
    [views]: `import { instances } from "./series.js";

${agenda}(all, from, to) {
  return all.flatMap(instances)
    ${visible}
    .sort((a,b) => a[2] - b[2]);
}

export function reminders(all, day) {
  return agenda(all, day, day + 1).map(([id, original]) => [id, original]);
}`,
  },
  examples: [schedule("first week", "return app.agenda([a,b],1,8);", [["A", 1, 1]])],
  preserve: [
    schedule("three rehearsals remain", "a.skip=[8]; return app.agenda([a],0,40);", [
      ["A", 1, 1],
      ["A", 15, 15],
      ["A", 22, 22],
    ]),
    schedule("same day, different series", "return app.reminders([b,a],15);", [
      ["B", 15],
      ["A", 15],
    ]),
    schedule("final cancellation", "a.skip=[22]; return app.reminders([a],22);", []),
  ],
  tasks: [
    {
      name: "calendar-moves",
      request:
        "Support an optional moves object keyed by original day with the replacement day as its value. Moves can cross calendar windows and two events can land on the same day. Cancellation takes priority.",
      draft: [[views, visible, `${visible}\n    ${lateMove}`]],
      example: schedule("one day later", "a.moves={8:9}; return app.agenda([a],7,10);", [["A", 8, 9]]),
      verify: [
        schedule("both sides of the window", "a.moves={1:9,8:15,22:7}; return app.agenda([a],7,15);", [
          ["A", 22, 7],
          ["A", 1, 9],
        ]),
        schedule("same reminder day", "a.moves={1:8}; return app.reminders([a,b],8);", [
          ["A", 1],
          ["A", 8],
          ["B", 8],
        ]),
        schedule("zero and a cancellation", "a.moves={8:0,15:0}; a.skip=[15]; return app.reminders([a],0);", [
          ["A", 8],
        ]),
      ],
      fix: [
        [views, `\n    ${lateMove}`, ""],
        [series, original, moved],
      ],
      next: {
        request:
          "Support an optional shift object {from, days} to move every original day at or after from by a signed number of days. Explicit moves take precedence and cancellations still win.",
        example: schedule("earlier next week", "a.shift={from:8,days:-2}; return app.reminders([a],6);", [
          ["A", 8],
        ]),
        verify: [
          schedule(
            "explicit moves and skipped days",
            "a.shift={from:8,days:2}; a.moves={15:8}; a.skip=[22]; return app.agenda([a],0,30);",
            [
              ["A", 1, 1],
              ["A", 15, 8],
              ["A", 8, 10],
            ],
          ),
        ],
        fix: [
          [
            series,
            "s.moves?.[day] ?? day",
            "s.moves?.[day] ?? (s.shift && day >= s.shift.from ? day + s.shift.days : day)",
          ],
        ],
      },
    },
    {
      name: "calendar-import",
      request:
        "Import older cancellation lists via importSkips(s, positions). Return a new series with those 1-based scheduled positions cancelled as well as its existing skips. Accept only integer positions within the series. Importing twice must not duplicate skips.",
      draft: expose(
        importer,
        `import { instances } from "./series.js";

export function importSkips(s, positions) {
  const dates = instances(s).map(row => row[1]);
  const skip = new Set(s.skip);
  for (const n of positions) {
    if (Number.isInteger(n) && n >= 1 && n <= dates.length) skip.add(dates[n-1]);
  }
  return {...s, skip:[...skip]};
}`,
      ),
      example: schedule("old third rehearsal", "return app.importSkips(a,[3]).skip;", [15]),
      verify: [
        schedule(
          "replayed import",
          "const once=app.importSkips(a,[2]); const twice=app.importSkips(once,[2]); return [twice.skip,app.reminders([twice],15)];",
          [[8], [["A", 15]]],
        ),
        schedule(
          "existing skip and bad rows",
          `a.skip=[1]; const s=app.importSkips(a,[0,2,5,1.5,"4",2]); return [app.agenda([s],0,30),s.skip.length,a.skip];`,
          [
            [
              ["A", 15, 15],
              ["A", 22, 22],
            ],
            2,
            [1],
          ],
        ),
      ],
      fix: [
        [importer, "import { instances }", "import { days }"],
        [importer, "instances(s).map(row => row[1])", "days(s)"],
      ],
      next: {
        request:
          "Also accept inclusive [first,last] pairs mixed with single positions. Ignore malformed ranges, including reversed or invalid endpoints.",
        example: schedule("two dates", "return app.importSkips(a,[[2,3]]).skip.sort((x,y)=>x-y);", [8, 15]),
        verify: [
          schedule(
            "overlap and malformed ranges",
            "return app.importSkips(a,[3,[2,3],[4,3],[0,1],[4,5],[1,3,4]]).skip.sort((x,y)=>x-y);",
            [8, 15],
          ),
        ],
        fix: [
          [
            importer,
            "if (Number.isInteger(n) && n >= 1 && n <= dates.length) skip.add(dates[n-1]);",
            `if (Array.isArray(n) && n.length !== 2) continue;
    const [first,last] = Array.isArray(n) ? n : [n,n];
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last > dates.length) continue;
    for (let i=first; i<=last; i++) skip.add(dates[i-1]);`,
          ],
        ],
      },
    },
    {
      name: "calendar-retractions",
      request:
        "Subscribers keep a copy of last week's feed. Finish retract(before, after, from, to) to list [id, original] keys that left the requested window between two complete snapshots, in the old agenda order.",
      draft: expose(feed, `import { agenda } from "./views.js";\n\n${retract}`),
      example: schedule("series removed", "return app.retract([a,b],[a],0,10);", [["B", 8]]),
      verify: [
        schedule(
          "new cancellations",
          "return app.retract([b,a],[{...a,skip:[8,22]},{...b,skip:[8]}],1,22);",
          [
            ["B", 8],
            ["A", 8],
          ],
        ),
        schedule("revised interval", "return app.retract([a],[{...a,every:14}],0,30);", [
          ["A", 8],
          ["A", 22],
        ]),
      ],
      fix: [
        [
          feed,
          ".filter(([id]) => !remaining.some(row => row[0] === id))",
          ".filter(([id, date]) => !remaining.some(row => row[0] === id && row[1] === date))",
        ],
      ],
      next: {
        request:
          "Add diff(before, after, from, to) returning {remove,add} with removed keys in old agenda order and newly visible keys in new agenda order.",
        example: schedule("a second series", "return app.diff([a],[a,b],8,15);", {
          remove: [],
          add: [["B", 8]],
        }),
        verify: [
          schedule("restore and shorten", "return app.diff([{...a,skip:[8]},b],[b,{...a,count:2}],1,22);", {
            remove: [["A", 15]],
            add: [["A", 8]],
          }),
        ],
        fix: [
          [
            feed,
            retractKey,
            `export function diff(before, after, from, to) {
  return {remove:retract(before,after,from,to), add:retract(after,before,from,to)};
}

${retractKey}`,
          ],
        ],
      },
    },
    {
      name: "calendar-pages",
      request:
        "Support page(all, from, to, limit, after). Return up to limit rows after the cursor, a JSON copy of a row in this agenda. Omit after for the first page. Every row must appear exactly once.",
      draft: [[views, agenda, `${page}\n\n${agenda}`]],
      example: schedule("second page", "return app.page([a],0,20,1,['A',1,1]);", [["A", 8, 8]]),
      verify: [
        schedule("first page", "return app.page([b,a],8,22,1);", [["B", 8, 8]]),
        schedule("split a day across pages", "return app.page([b,a],0,22,2,['B',8,8]);", [
          ["A", 8, 8],
          ["B", 15, 15],
        ]),
        schedule("narrow window", "return app.page([a,b],8,15,8,['A',8,8]);", [["B", 8, 8]]),
        schedule("end of list", "return app.page([b,a],0,30,3,['A',22,22]);", []),
      ],
      fix: [
        [
          views,
          "return rows.filter(row => !after || row[2] > after[2]).slice(0, limit);",
          `const start = after ? rows.findIndex(row => row[0] === after[0] && row[1] === after[1]) + 1 : 0;
  return rows.slice(start, start + limit);`,
        ],
      ],
      next: {
        request:
          "Add a final optional reverse boolean. When true, paginate the reversed agenda using the same cursor rule, including the reverse order within a day.",
        example: schedule("latest first", "return app.page([a],0,20,1,null,true);", [["A", 15, 15]]),
        verify: [
          schedule("reverse ties", "return app.page([a,b],1,20,2,['B',15,15],true);", [
            ["A", 15, 15],
            ["B", 8, 8],
          ]),
        ],
        fix: [
          [views, "limit, after)", "limit, after, reverse)"],
          [views, "const start =", "if (reverse) rows.reverse();\n  const start ="],
        ],
      },
    },
    {
      name: "calendar-busy",
      request:
        "Add busy(all, from, to) for a room display. Merge occupied days into maximal consecutive spans [start,end) in ascending order. Hide event identities.",
      draft: [[views, agenda, `${busy}\n\n${agenda}`]],
      example: schedule("daily classes", "a.every=1; return app.busy([a],0,10);", [[1, 5]]),
      verify: [
        schedule("same day counts once", "return app.busy([a,b],8,22);", [
          [8, 9],
          [15, 16],
        ]),
        schedule("cancelled in the middle", "a.every=1; a.skip=[2]; return app.busy([a],1,5);", [
          [1, 2],
          [3, 5],
        ]),
        schedule("empty window", "return app.busy([b],8,8);", []),
      ],
      fix: [],
      next: {
        request:
          "Add free(all, from, to) returning all maximal unoccupied spans in the window in the same format as busy.",
        example: schedule("inside gap", "return app.free([a],1,9);", [[2, 8]]),
        verify: [
          schedule("empty calendar", "return app.free([],0,10);", [[0, 10]]),
          schedule("both window edges", "a.every=1; return app.free([a,b],0,10);", [
            [0, 1],
            [5, 8],
            [9, 10],
          ]),
        ],
        fix: [
          [
            views,
            agenda,
            `export function free(all, from, to) {
  const gaps = [];
  let start = from;
  for (const [left, right] of busy(all, from, to)) {
    if (start < left) gaps.push([start, left]);
    start = right;
  }
  if (start < to) gaps.push([start, to]);
  return gaps;
}

${agenda}`,
          ],
        ],
      },
    },
  ],
};
