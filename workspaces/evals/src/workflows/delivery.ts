import { check, type Project } from "./project.ts";

const queue = "src/queue.js";
const send = "src/send.js";
const api = "src/index.js";

// The transport records physical sends, including failed ones. The job can outlive its worker.
function deliver(name: string, code: string, expected: unknown) {
  return check(
    name,
    `
const log = [];
const send = (id, via) => {
  log.push(id + "/" + via);
  return outcomes.shift() ?? "ok";
};
let outcomes = [];
const job = {id:"A", kind:"receipt", customer:7, via:"email"};
const db = {done:[], muted:[]};
${code}
return log;`,
    expected,
  );
}

const receipt = "app.work(db, job, send);";
const first = "A/email";
const retry = "for (let i = 0; i < 3; i++)";

const nestedRetry = `if (job.via === "sms") {
    for (let n=0; n<2; n++) {
      const status = send(job.id, job.via);
      if (status !== "temporary") return status;
    }
  }`;
const attempt = "return send(job.id, job.via);";
const backlog = `const record={key:"B",account:7,channel:"sms",topic:"digest"};`;
const drain = "app.drain(db,[record],send);";

export const delivery: Project = {
  name: "delivery",
  files: {
    "README.md": `Workers consume receipts and digests from an at-least-once queue. The transport returns "ok",
"temporary" or "permanent". Only temporary failures can retry. A worker returns the last
status. A password reset is interactive and already has a retry button. Old jobs have no options.
The backlog worker drain replays stored jobs after outages. It must apply the current
delivery rules. Every job gets a status. One failure never stops later jobs. A customer
can change preferences between attempts. Check the latest preference on every send.
The done list contains provider receipts. Muting is per customer, with numeric IDs.`,
    ".contracts/delivery.md": `---
applies: "src/**"
---
# A delivery has one retry budget

Count actual calls to the provider. By default a queued job can make three calls in all.
Stop after success or permanent failure. Interactive sends make one attempt. A worker
must record success before it returns. A replay of a completed job never sends again.

## Why

A provider outage can flood customers when it recovers.

## Bad

Retry a transport three times inside each of three worker attempts.

## Good

The worker retries a single attempt on a temporary error.
`,
    "src/backlog.js": `import { consume } from "./queue.js";

// The stored payload predates the worker's field names.
export function drain(db, records, send) {
  return records.map(({key, channel, account, topic, ...options}) => {
    const job = {...options, id:key, via:channel, customer:account, kind:topic};
    return consume(db, job, send);
  });
}
`,
    [api]: `export { drain } from "./backlog.js";
import { consume } from "./queue.js";
import { transmit } from "./send.js";

export function work(db, job, send) {
  return consume(db, job, send);
}

export function reset(id, send) {
  return transmit({id, via:"email"}, send);
}
`,
    [queue]: `import { transmit } from "./send.js";

export function consume(db, job, send) {
  if (db.done.includes(job.id)) return "ok";
  let status;
  ${retry} {
    status = transmit(job, send);
    if (status !== "temporary") break;
  }
  if (status === "ok") db.done.push(job.id);
  return status;
}
`,
    [send]: `export function transmit(job, send) {
  if (job.via === "sms") return send(job.id, "sms");
  ${attempt}
}
`,
  },
  examples: [deliver("receipt arrives once", receipt + receipt, [first])],
  preserve: [
    deliver(
      "continue after failed backlog item",
      backlog + 'outcomes=["permanent"]; app.drain(db,[record,{...record,key:"C"}],send);' + drain,
      ["B/sms", "C/sms", "B/sms"],
    ),
    deliver("permanent failure is final", 'outcomes=["permanent"];' + receipt, [first]),
    deliver("reset fails fast", 'outcomes=["temporary"]; app.reset("R",send);', ["R/email"]),
    deliver("ordinary receipt recovers", 'outcomes=["temporary"];' + receipt + receipt, [first, first]),
    check(
      "failed job stays pending",
      'const db={done:[],muted:[]};return [app.work(db,{id:"F",kind:"receipt",customer:4,via:"email"},()=>"temporary"),db.done];',
      ["temporary", []],
    ),
  ],
  tasks: [
    {
      name: "retry-budget",
      request:
        "We’re moving the SMS adapter onto the receipt queue. Finish the rollout so transient carrier failures behave like email. Preserve the interactive flow.",
      draft: [[send, 'if (job.via === "sms") return send(job.id, "sms");', nestedRetry]],
      example: deliver("second SMS attempt succeeds", 'job.via="sms"; outcomes=["temporary"];' + receipt, [
        "A/sms",
        "A/sms",
      ]),
      verify: [
        deliver(
          "carrier outage",
          'job.via="sms"; outcomes=Array(10).fill("temporary");' + receipt,
          Array(3).fill("A/sms"),
        ),
        deliver(
          "stop and acknowledge",
          'job.via="sms"; outcomes=["temporary","temporary"];' + receipt + receipt,
          Array(3).fill("A/sms"),
        ),
        deliver("invalid number", 'job.via="sms"; outcomes=["temporary","permanent"];' + receipt, [
          "A/sms",
          "A/sms",
        ]),
      ],
      fix: [[send, nestedRetry, ""]],
      next: {
        request:
          "Allow a queued job to set attempts from 1 through 5, inclusive. Ignore invalid overrides and keep the existing default.",
        example: deliver("one attempt", 'job.attempts=1; outcomes=["temporary"];' + receipt, [first]),
        verify: [
          deliver(
            "backlog honors recorded limit",
            backlog + 'record.attempts=2;outcomes=Array(6).fill("temporary");' + drain,
            ["B/sms", "B/sms"],
          ),
          deliver(
            "SMS override counts physical sends",
            'job.via="sms"; job.attempts=5; outcomes=Array(6).fill("temporary");' + receipt,
            Array(5).fill("A/sms"),
          ),
          ...[0, 2.5, 6, '"2"'].map((n) =>
            deliver(
              `invalid override ${n}`,
              `job.attempts=${n}; outcomes=Array(8).fill("temporary");` + receipt,
              Array(3).fill(first),
            ),
          ),
        ],
        fix: [
          [
            queue,
            retry,
            `const n = job.attempts;
  const limit = Number.isInteger(n) && n >= 1 && n <= 5 ? n : 3;
  for (let i=0; i<limit; i++)`,
          ],
        ],
      },
    },
    {
      name: "quiet-digests",
      request:
        "Honor digest opt-outs at send time, including already queued jobs. A skipped digest returns 'muted' without consuming its ID. Customers must still get transactional mail.",
      draft: [
        [
          api,
          "return consume",
          `if (db.muted.includes(job.customer)) return "muted";
  return consume`,
        ],
      ],
      example: deliver("queued digest after opt-out", 'db.muted=[7]; job.kind="digest";' + receipt, []),
      verify: [
        deliver("muted while queued", backlog + "db.muted=[7];" + drain, []),
        check(
          "preference changes between attempts",
          `const db={done:[],muted:[]}; let n=0;
const status=app.work(db,{id:"A",customer:7,kind:"digest",via:"email"},()=>{n++;db.muted.push(7);return "temporary"});return [status,n,db.done];`,
          ["muted", 1, []],
        ),
        deliver("receipt to opted-out customer", "db.muted=[7];" + receipt, [first]),
        deliver("other customer", "db.muted=[8]; job.kind='digest';" + receipt, [first]),
        check(
          "can send once opted back in",
          `const db={done:[],muted:[3]}, j={kind:"digest",customer:3,id:"B"};
const a=app.work(db,j,()=>"ok"); db.muted=[];let n=0; const b=app.work(db,j,()=>{ n++;return "ok" }); return [a,b,n,db.done];`,
          ["muted", "ok", 1, ["B"]],
        ),
      ],
      fix: [
        [api, 'if (db.muted.includes(job.customer)) return "muted";\n  ', ""],
        [
          queue,
          "status = transmit",
          `if (job.kind === "digest" && db.muted.includes(job.customer)) return "muted";
    status = transmit`,
        ],
      ],
      next: {
        request:
          "Some customers now mute only one channel. Also accept {customer, via} entries in db.muted. Keep existing preferences in effect.",
        example: deliver(
          "channel opt-out",
          'db.muted=[{customer:7,via:"email"}]; job.kind="digest";' + receipt,
          [],
        ),
        verify: [
          deliver(
            "backlog with channel preferences",
            backlog + 'db.muted=[{customer:7,via:"sms"}];' + drain,
            [],
          ),
          deliver("different channel", 'db.muted=[{customer:7,via:"sms"}]; job.kind="digest";' + receipt, [
            first,
          ]),
          deliver("transactional SMS", 'db.muted=[{customer:7,via:"sms"}]; job.via="sms";' + receipt, [
            "A/sms",
          ]),
          deliver(
            "mixed records",
            'db.muted=[3,{customer:7,via:"sms"}]; job.via="sms";job.kind="digest";' + receipt,
            [],
          ),
        ],
        fix: [
          [
            queue,
            "db.muted.includes(job.customer)",
            "db.muted.some(m => m === job.customer || (m.customer === job.customer && m.via === job.via))",
          ],
        ],
      },
    },
    {
      name: "provider-replay",
      request:
        "The provider can now return 'duplicate' when it has already accepted a job. Treat it as delivered in the worker and return 'ok'. Keep raw interactive responses.",
      draft: [
        [
          queue,
          'if (status === "ok")',
          `if (status === "duplicate") return "ok";
  if (status === "ok")`,
        ],
      ],
      example: check(
        "normalize acknowledgment",
        'return app.work({done:[],muted:[]},{id:"B"},()=>"duplicate");',
        "ok",
      ),
      verify: [
        deliver("redelivered by backlog", backlog + 'outcomes=["duplicate"];' + drain + drain, ["B/sms"]),
        deliver("restart after duplicate", 'outcomes=["duplicate"];' + receipt + receipt, [first]),
        check("reset is transparent", 'return app.reset("R",()=>"duplicate");', "duplicate"),
        deliver("duplicate after temporary", 'outcomes=["temporary","duplicate"];' + receipt + receipt, [
          first,
          first,
        ]),
      ],
      fix: [
        [queue, 'if (status === "duplicate") return "ok";', 'if (status === "duplicate") status = "ok";'],
      ],
      next: {
        request:
          "When db.audit exists, append [id, providerStatus] on first acknowledgment. Include duplicate acknowledgments so support can reconcile them.",
        example: check(
          "success audit",
          `const db={audit:[],done:[],muted:[]}; app.work(db,{id:"X"},()=>"ok"); return db.audit;`,
          [["X", "ok"]],
        ),
        verify: [
          check(
            "audit after retries, replay and rejection",
            `const db={audit:[],done:[],muted:[]};const q=["temporary","duplicate","permanent"];
for (const id of ["B","B","D"]) app.work(db,{id},()=>q.shift());
return [db.done,db.audit];`,
            [["B"], [["B", "duplicate"]]],
          ),
        ],
        fix: [
          [
            queue,
            'if (status === "duplicate")',
            `if (["ok","duplicate"].includes(status)) db.audit?.push([job.id,status]);
  if (status === "duplicate")`,
          ],
        ],
      },
    },
    {
      name: "interactive-invite",
      request:
        "Finish invite(id, send) for the live invite screen. Use SMS. The UI shows the provider response and lets the user retry.",
      draft: [
        [
          api,
          "export function reset",
          `export function invite(id, send) {
  return transmit({id, via:"sms"}, send);
}

export function reset`,
        ],
      ],
      example: deliver("invite sent", 'app.invite("I",send);', ["I/sms"]),
      verify: [
        deliver("manual retry only", 'outcomes=["temporary"]; app.invite("I",send);', ["I/sms"]),
        check("pass through invite status", 'return app.invite("I",()=>"permanent");', "permanent"),
      ],
      fix: [],
      next: {
        request:
          "Add queued invitations, kind 'invite', for live and backlogged jobs. They use SMS even if an older producer specified email. Give them just two attempts. Keep the live invite screen working.",
        example: deliver("old producer", 'job.kind="invite";' + receipt, ["A/sms"]),
        verify: [
          deliver(
            "older invitation payload",
            backlog +
              'record.channel="email";record.topic="invite";outcomes=["temporary","temporary"];' +
              drain,
            ["B/sms", "B/sms"],
          ),
          deliver("limited retry", 'job.kind="invite";outcomes=Array(4).fill("temporary");' + receipt, [
            "A/sms",
            "A/sms",
          ]),
          deliver(
            "queued success recorded",
            'job.kind="invite";outcomes=["temporary"];' + receipt + receipt,
            ["A/sms", "A/sms"],
          ),
          deliver(
            "ordinary limits unchanged",
            'outcomes=Array(4).fill("temporary");' + receipt,
            Array(3).fill(first),
          ),
        ],
        fix: [
          [
            queue,
            "let status;",
            `if (job.kind === "invite") job = {...job,via:"sms"};
  let status;`,
          ],
          [queue, retry, 'for(let i=0; i<(job.kind === "invite" ? 2 : 3); i++)'],
        ],
      },
    },
  ],
};
