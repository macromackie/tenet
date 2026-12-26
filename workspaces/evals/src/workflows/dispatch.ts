import { check, type Project } from "./project.ts";

const api = "src/index.js";
const queue = "src/queue.js";
const archive = "src/archive.js";
const route = "send(job.printer, job.id)";
const loop = "while (remaining > 0) {\n    remaining--;";
const record = "attempts: row.tries";
const call = "const result = " + route + ";";
const fallback = `let result = ${route};
    if (result === "offline" && job.backup) result = send(job.backup, job.id);`;
const switchPrinter = `const result = send(printer, job.id);
    if (result === "offline" && job.backup && printer !== job.backup && remaining) {
      printer = job.backup;
      continue;
    }`;
const entry = 'export { work } from "./queue.js";';
const wrapper = `import { work as dispatch } from "./queue.js";
export function work(db, job, send) {
  if (db.recalled.includes(job.id)) return "recalled";
  return dispatch(db, job, send);
}`;
const reprint = 'export function reprint(id, send) { return send("counter", id); }';

function print(name: string, code: string, expected: unknown, ...calls: string[]) {
  return check(
    name,
    `const db = {done:[], recalled:[]}, calls = [], replies = [];
const job = {id:"A", printer:"kitchen", attempts:0};
const row = {ticket:"A", endpoint:"kitchen", tries:0};
const send = (printer, id) => { calls.push(printer + "/" + id); return replies.shift() ?? "sent"; };
const work = () => app.work(db, job, send);
const restore = (rows=[row]) => app.restore(db, rows, send);
const result = (() => { ${code} })();
return [result, calls];`,
    [expected, calls],
  );
}

const kitchen = "kitchen/A";
const bar = "bar/A";
const backup = 'job.backup="bar";';
const recall = 'db.recalled.push("A");';
const outage = 'replies.push("offline", "busy", "sent");';
const failover = backup + outage;
const paused = 'db.paused=["kitchen"];';

export const dispatch: Project = {
  name: "dispatch",
  files: {
    "README.md": `Each order ticket goes to a kitchen printer. The driver returns sent, busy or offline.
Queued tickets have a lifetime budget of three physical sends. The caller supplies the prior send count in attempts.
Retry busy while budget remains. Return the last status, or exhausted if no budget remained.
Record sent IDs in db.done. Completed tickets return sent without another print.
Restore processes old rows in order, with tries counting prior sends. Return one status per row.
Interactive test prints bypass the queue. A cashier can try again by hand.`,
    [api]: `${entry}
export { restore } from "./archive.js";

export function test(printer, send) { return send(printer, "test"); }
`,
    [archive]: `import { work } from "./queue.js";

export function restore(db, rows, send) {
  return rows.map(row => work(db, {id: row.ticket, printer: row.endpoint, ${record}}, send));
}
`,
    [queue]: `export function work(db, job, send) {
  if (db.done.includes(job.id)) return "sent";
  let remaining = 3 - job.attempts;
  if (remaining <= 0) return "exhausted";
  ${loop}
    ${call}
    if (result === "sent") db.done.push(job.id);
    if (result !== "busy") return result;
  }
  return "busy";
}
`,
  },
  examples: [print("queued ticket", "return work();", "sent", kitchen)],
  preserve: [
    print("interactive test", 'replies.push("busy"); return app.test("bar",send);', "busy", "bar/test"),
    print("outage without backup", `${outage} return [work(), db.done];`, ["offline", []], kitchen),
    print(
      "old records",
      `replies.push("busy");
return [restore([{...row,ticket:"C",tries:2}, row, row, {...row,ticket:"B",tries:3}]), db.done];`,
      [["busy", "sent", "sent", "exhausted"], ["A"]],
      "kitchen/C",
      kitchen,
    ),
  ],
  tasks: [
    {
      name: "dispatch-failover",
      request:
        "Queued tickets and archived rows can set backup to a second printer name. On offline, switch to that distinct printer for all remaining attempts. Never exceed the lifetime budget. Stop if the backup is offline too.",
      draft: [[queue, call, fallback]],
      example: print("backup", `${backup} replies.push("offline"); return work();`, "sent", kitchen, bar),
      verify: [
        print("busy backup", `${failover} return [work(),restore()];`, ["sent", ["sent"]], kitchen, bar, bar),
        print("last send", `${failover} job.attempts=2; return work();`, "offline", kitchen),
        print(
          "restore",
          `row.backup="bar"; row.tries=1; ${outage} return restore();`,
          ["busy"],
          kitchen,
          bar,
        ),
        print(
          "both offline",
          `${backup} replies.push("offline","offline"); return work();`,
          "offline",
          kitchen,
          bar,
        ),
        print("same printer", `job.backup="kitchen"; ${outage} return work();`, "offline", kitchen),
      ],
      fix: [
        [archive, record, record + ", backup: row.backup"],
        [queue, loop, "let printer = job.printer;\n  " + loop],
        [queue, fallback, switchPrinter],
      ],
      next: {
        request:
          "Some jobs and archived rows resume after failover. For onBackup:true with a backup configured, start on the backup and never switch back. Count prior sends as usual.",
        example: print("resumed", `${backup} job.onBackup=true; return work();`, "sent", bar),
        verify: [
          print(
            "last restored call",
            `row.backup="bar"; row.onBackup=true; row.tries=2; ${outage} return restore();`,
            ["offline"],
            bar,
          ),
          print("missing backup", "job.onBackup=true; return work();", "sent", kitchen),
        ],
        fix: [
          [archive, record, record + ", onBackup: row.onBackup"],
          [
            queue,
            "let printer = job.printer;",
            "let printer = job.onBackup && job.backup ? job.backup : job.printer;",
          ],
        ],
      },
    },
    {
      name: "dispatch-recall",
      request:
        "db.recalled lists ticket IDs withdrawn by the kitchen. Before each queued send, including retries, return recalled if the ID is on the list. Keep completed tickets final. Old databases may lack the list.",
      draft: [[api, entry, wrapper]],
      example: print("withdrawn", `${recall} return work();`, "recalled"),
      verify: [
        print("replay after recall", `work(); ${recall} return work();`, "sent", kitchen),
        print(
          "legacy batch",
          `${recall} return restore([row,{...row,ticket:"B"}]);`,
          ["recalled", "sent"],
          "kitchen/B",
        ),
        print(
          "recall between sends",
          `const status = app.work(db,job, (...args) => {
  ${recall}
  replies.push("busy");
  return send(...args);
});
return [status, db.done];`,
          ["recalled", []],
          kitchen,
        ),
        print("old database", "delete db.recalled; return work();", "sent", kitchen),
      ],
      fix: [
        [api, wrapper, entry],
        [queue, loop, loop + '\n    if (db.recalled?.includes(job.id)) return "recalled";'],
      ],
      next: {
        request:
          "Let the kitchen pause a printer via db.paused, an optional list of printer names. Return paused instead of sending queued tickets while paused. Completion and recall take priority. Keep interactive tests available.",
        example: print("pause", `${paused} return work();`, "paused"),
        verify: [
          print(
            "resume",
            `${paused} const first=restore(); db.paused=[]; return [first,restore()];`,
            [["paused"], ["sent"]],
            kitchen,
          ),
          print(
            "recall takes priority",
            `${paused} ${recall} return [work(),app.test("kitchen",send)];`,
            ["recalled", "sent"],
            "kitchen/test",
          ),
        ],
        fix: [[queue, call, 'if (db.paused?.includes(job.printer)) return "paused";\n    ' + call]],
      },
    },
    {
      name: "dispatch-reprint",
      request:
        "Add reprint(id, send) for cashiers. Print one copy on the counter printer and return the driver status immediately, even when the queued original already printed.",
      draft: [[api, "export function test", reprint + "\n\nexport function test"]],
      example: print("cashier copy", 'return app.reprint("A",send);', "sent", "counter/A"),
      verify: [
        print(
          "busy after original",
          'work(); replies.push("busy"); return [app.reprint("A",send),db.done];',
          ["busy", ["A"]],
          kitchen,
          "counter/A",
        ),
        print(
          "second copy",
          'replies.push("offline"); return [app.reprint("B",send),app.reprint("B",send)];',
          ["offline", "sent"],
          "counter/B",
          "counter/B",
        ),
      ],
      fix: [],
      next: {
        request:
          "Allow a cashier to specify a third argument, the printer name, for a single reprint. Default subsequent reprints to the counter.",
        example: print("named printer", 'return app.reprint("A",send,"bar");', "sent", bar),
        verify: [
          print(
            "busy elsewhere",
            'replies.push("busy"); return [app.reprint("B",send,"kitchen"),app.reprint("B",send)];',
            ["busy", "sent"],
            "kitchen/B",
            "counter/B",
          ),
        ],
        fix: [
          [
            api,
            reprint,
            'export function reprint(id, send, printer="counter") { return send(printer, id); }',
          ],
        ],
      },
    },
  ],
};
