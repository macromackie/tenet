import { check, type Project } from "./project.ts";

const releases = "src/releases.js";
const reads = "src/reads.js";
const locales = "src/locales.js";
const outbox = "src/outbox.js";
const lookup = "return preview(db,page,lang,current(db,page,lang));";

function edition(name: string, run: string, expected: unknown) {
  return check(
    name,
    `
const db = {
  revisions: [
    ["home","en",1,"Welcome"], ["home","en",2,"Hello"], ["home","en",3,"Draft",false],
    ["home","en",4,"Morning"], ["home","fr",1,"Bonjour"], ["home","fr",2,""],
    ["home","fr-CA",1,"Allo"], ["news","en",1,"Launch"], ["news","en",2,"Update"]
  ].map(([page,lang,id,body,approved=true])=>({page,lang,id,body,approved})),
  log: [], queue: []
};
const release=(...ids)=>ids.map(id=>app.publish(db,"home","en",id));
const live=()=>app.view(db,"home","en");
const audit=()=>db.log.map(e=>e.page+"/"+e.lang+"/"+e.id);
${run}`,
    expected,
  );
}

const choices = 'export const choices = tag => [tag,"en"];';
const fallback = `const source = language(db,page,lang);
  return source === null ? null : preview(db,page,source,current(db,page,source));
}

function language(db,page,lang) {
  return choices(lang).find(l=>preview(db,page,l,current(db,page,l))) ?? null;`;

const rollback = `export function rollback(db,page,lang) {
  const target = db.log.filter(e=>e.page===page).at(-2);
  return !!target && publish(db,page,lang,target.id);
}`;
const preceding = `const history = db.log.filter(e=>e.page===page && e.lang===lang);
  const target = history.filter((e,i)=>e.id!==history[i-1]?.id).at(-2);`;
const undo = 'app.rollback(db,"home","en")';

const schedule = `const queue=(id,at,page="home")=>db.queue.push({id,at,page,lang:"en"});
const pending=()=>db.queue.map(j=>j.id);`;
const drain = `export function drain(db,now) {
  let count = 0;
  const due = db.queue.filter(j=>j.at<=now).sort((a,b)=>a.at-b.at);
  for (const j of due) {
    if (publish(db,j.page,j.lang,j.id)) count++;
  }
  db.queue = db.queue.filter(j=>j.at>now);
  return count;
}`;

const guard = "if (expected && current(db,page,lang)!==expected) return false;";
const checked = "if (expected!==undefined && current(db,page,lang)!==expected) return false;";
const cutoff = `export function viewAt(db,page,lang,count) {
  return view({...db,log:db.log.slice(0,count)},page,lang);
}`;

export const publishing: Project = {
  name: "publishing",
  files: {
    "README.md": `A newsroom stores revisions by page slug, language tag and positive numeric id.
IDs are local to a page and language. Tags are a language such as fr or a regional variant
such as fr-CA. Editors use preview to read an exact revision, including drafts.
The website calls view and the newsletter calls digest for a list of pages.
Both serve public editions. A published empty string is an intentional blank page.
Missing content returns null.
publish returns a boolean. The editor's outbox uses submit to replay a single release.
Each successful release appends {page,lang,id}, even if it repeats an earlier release.
Jobs in db.queue have {page,lang,id,at}. The at field is a numeric due time.
Editors can approve revisions after scheduling. Each job requests one release.
db.log is append-only and its order is authoritative. Old editions must remain reproducible.
All exports from index.js have external callers.`,
    ".contracts/publication.md": `---
applies: "src/**"
---
# Public pages come from the release log

Readers and newsletters see the last released revision of the selected page and language.
Only approved revisions can enter the log. Every way of publishing must enforce the same
conditions. A rejected release leaves the public edition and its history unchanged.

## Why

A preview may include tomorrow's embargoed announcement.

## Bad

Render the highest revision number after a rollback.

## Good

Render the last committed entry even if a newer draft exists.
`,
    "src/index.js": `export * from "./releases.js";
export * from "./reads.js";
export {submit} from "./outbox.js";
`,
    "src/revisions.js": `export function revision(db,page,lang,id) {
  return db.revisions.find(r=>r.page===page && r.lang===lang && r.id===id);
}
`,
    [releases]: `import {revision} from "./revisions.js";

export function current(db,page,lang) {
  return db.log.slice().reverse().find(e=>e.page===page && e.lang===lang)?.id ?? null;
}

export function publish(db,page,lang,id) {
  if (!revision(db,page,lang,id)?.approved) return false;
  db.log.push({page,lang,id});
  return true;
}
`,
    [outbox]: `import {publish} from "./releases.js";

export function submit(db,packet) {
  return publish(db,packet.page,packet.lang,packet.id);
}
`,
    [reads]: `import {revision} from "./revisions.js";
import {current} from "./releases.js";

export function preview(db,page,lang,id) {
  return revision(db,page,lang,id)?.body ?? null;
}

export function view(db,page,lang) {
  ${lookup}
}

export function digest(db,pages,lang) {
  return pages.map(page=>view(db,page,lang));
}
`,
  },
  examples: [edition("new edition", "release(1,2);return live();", "Hello")],
  preserve: [
    edition(
      "preview stays private",
      'release(1);return [app.preview(db,"home","en",3),release(3,8),live(),db.log.length];',
      ["Draft", [false, false], "Welcome", 1],
    ),
    edition(
      "republishing after a correction",
      'release(2,1);app.submit(db,{page:"news",lang:"en",id:1});return app.digest(db,["news","home","missing"],"en");',
      ["Launch", "Welcome", null],
    ),
    edition(
      "outbox retains repeat releases",
      'release(1);app.submit(db,{page:"home",lang:"en",id:1});return audit();',
      ["home/en/1", "home/en/1"],
    ),
  ],
  tasks: [
    {
      name: "regional-editions",
      request:
        "For each public page, try the requested regional tag, then its language, then English. Serve the first published translation. Language-only tags also fall back to English. Keep editor previews exact.",
      draft: [
        [locales, "", choices],
        [reads, "import {current}", 'import {choices} from "./locales.js";\nimport {current}'],
        [reads, lookup, fallback],
      ],
      example: edition("French missing", 'release(1);return app.view(db,"home","fr");', "Welcome"),
      verify: [
        edition(
          "newsletter resolves each page",
          `release(1);
app.publish(db,"home","fr",1);
app.publish(db,"news","en",2);
return [app.view(db,"home","fr-CA"),app.digest(db,["home","news"],"fr-CA")];`,
          ["Bonjour", ["Bonjour", "Update"]],
        ),
        edition(
          "intentional blank",
          `release(2);
app.publish(db,"home","fr",2);
return [app.view(db,"home","fr"),app.digest(db,["home"],"fr")];`,
          ["", [""]],
        ),
        edition(
          "regional fallback preserves a blank release",
          `release(2);
app.publish(db,"home","fr",2);
return app.view(db,"home","fr-FR");`,
          "",
        ),
        edition(
          "preview and release identity",
          `release(2);
const french=app.current(db,"home","fr");
app.publish(db,"home","fr",1);
app.publish(db,"home","fr-CA",1);
return [french,app.view(db,"home","fr-CA"),app.preview(db,"home","fr-CA",2)];`,
          [null, "Allo", null],
        ),
      ],
      fix: [
        [locales, choices, 'export const choices = tag => [...new Set([tag,tag.split("-")[0],"en"])];'],
        [reads, "preview(db,page,l,current(db,page,l))", "current(db,page,l)!==null"],
      ],
      next: {
        request:
          "Expose language(db,page,lang) to label the translation actually served. Return its tag or null when there is no release.",
        example: edition("English label", 'release(1);return app.language(db,"home","de");', "en"),
        verify: [
          edition(
            "empty page has a source",
            `release(2);
app.publish(db,"home","fr",2);
return [app.view(db,"home","fr-CA"),app.language(db,"home","fr-CA"),app.language(db,"news","fr-CA")];`,
            ["", "fr", null],
          ),
        ],
        fix: [[reads, "function language(", "export function language("]],
      },
    },
    {
      name: "restore-edition",
      request:
        "Add rollback(db,page,lang) to republish the preceding release for this translation. Collapse adjacent repeats within that translation. Return false without a write if there is no previous edition.",
      draft: [[releases, "export function publish", `${rollback}\n\nexport function publish`]],
      example: edition("restore first story", `release(1,2);return [${undo},live()];`, [true, "Welcome"]),
      verify: [
        edition("consecutive repeats", `release(4,1,1);${undo};return [live(),db.log.map(e=>e.id)];`, [
          "Morning",
          [4, 1, 1, 4],
        ]),
        edition(
          "interleaved translations",
          `release(1);app.publish(db,"home","fr",2);release(4);return [${undo},live(),app.view(db,"home","fr")];`,
          [true, "Welcome", ""],
        ),
        edition("no distinct predecessor", `release(2,2);return [${undo},db.log.length];`, [false, 2]),
      ],
      fix: [[releases, "const target = db.log.filter(e=>e.page===page).at(-2);", preceding]],
      next: {
        request:
          "Let rollback take a fourth argument for how many transitions to undo. Default to one. Earlier rollbacks count as transitions too. Return false without writing for invalid distances, including zero.",
        example: edition(
          "undo two",
          'release(1,2,4);app.rollback(db,"home","en",2);return live();',
          "Welcome",
        ),
        verify: [
          edition(
            "a repeat after a change counts",
            'release(1,2,1,4);return [app.rollback(db,"home","en",0),app.rollback(db,"home","en",3),live(),db.log.length];',
            [false, true, "Welcome", 5],
          ),
        ],
        fix: [
          [
            releases,
            "rollback(db,page,lang) {",
            "rollback(db,page,lang,steps=1) {\n  if (!Number.isInteger(steps) || steps<1) return false;",
          ],
          [releases, ".at(-2)", ".at(-1-steps)"],
        ],
      },
    },
    {
      name: "embargo-queue",
      request:
        "drain(db,now) should release due jobs from db.queue in timestamp order, FIFO for ties, returning the success count. Leave future and rejected entries in their original relative order for the next worker.",
      draft: [[releases, "export function publish", `${drain}\n\nexport function publish`]],
      example: edition(
        "only due jobs",
        `${schedule} queue(2,7);queue(1,3);return [app.drain(db,3),live(),pending()];`,
        [1, "Welcome", [2]],
      ),
      verify: [
        edition(
          "approval arrives late",
          `${schedule}
queue(3,1);
queue(1,2);
const first=app.drain(db,2);
db.revisions.find(r=>r.id===3).approved=true;
return [first,app.drain(db,3),app.drain(db,3),live(),audit()];`,
          [1, 1, 0, "Draft", ["home/en/1", "home/en/3"]],
        ),
        edition(
          "one refusal delays nobody",
          `${schedule}
queue(4,9);
queue(3,5);
queue(2,6);
queue(1,6);
queue(1,4,"news");
queue(1,8);
return [app.drain(db,6),pending(),audit()];`,
          [3, [4, 3, 1], ["news/en/1", "home/en/2", "home/en/1"]],
        ),
      ],
      fix: [
        [
          releases,
          "if (publish(db,j.page,j.lang,j.id)) count++;",
          "if (publish(db,j.page,j.lang,j.id)) {\n      count++;\n      db.queue.splice(db.queue.indexOf(j),1);\n    }",
        ],
        [releases, "  db.queue = db.queue.filter(j=>j.at>now);\n", ""],
      ],
      next: {
        request:
          "Give drain a third argument limiting successful publications per run. Zero pauses the worker. Omission keeps existing behavior.",
        example: edition("pause", `${schedule} queue(2,1);return [app.drain(db,2,0),pending()];`, [0, [2]]),
        verify: [
          edition(
            "a rejected job is free",
            `${schedule} queue(4,3);queue(3,1);queue(2,2);return [app.drain(db,4,1),live(),pending()];`,
            [1, "Hello", [4, 3]],
          ),
        ],
        fix: [
          [releases, "drain(db,now)", "drain(db,now,limit=Infinity)"],
          [releases, "for (const j of due) {", "for (const j of due) {\n    if (count>=limit) break;"],
        ],
      },
    },
    {
      name: "stale-edition",
      request:
        "Let publish take a fifth parameter expected, also supported on submit packets. Reject stale releases when the current revision differs. Null requires a first release. Old callers omit the guard.",
      draft: [
        [releases, "publish(db,page,lang,id) {", `publish(db,page,lang,id,expected) {\n  ${guard}`],
        [outbox, "packet.lang,packet.id)", "packet.lang,packet.id,packet.expected ?? undefined)"],
      ],
      example: edition(
        "editor saw an older page",
        'release(2);return app.publish(db,"home","en",4,1);',
        false,
      ),
      verify: [
        edition(
          "first translation race",
          'release(1);return [app.publish(db,"home","en",2,null),app.publish(db,"home","fr",2,null),db.log.length];',
          [false, true, 2],
        ),
        edition(
          "outbox replays an edit",
          `release(2);
const p={page:"home",lang:"en",id:4,expected:2};
return [app.submit(db,p),app.submit(db,p),app.submit(db,{...p,expected:null}),db.log.length];`,
          [true, false, false, 2],
        ),
      ],
      fix: [
        [releases, guard, checked],
        [outbox, "packet.expected ?? undefined", "packet.expected"],
      ],
      next: {
        request:
          "Also support expected as {id,count}, guarding both the current revision and the number of past releases for the same page and language. This detects an intervening rollback.",
        example: edition(
          "current snapshot",
          'release(1);return app.publish(db,"home","en",4,{id:1,count:1});',
          true,
        ),
        verify: [
          edition(
            "a rollback invalidates old snapshots",
            `release(1,2,1);app.publish(db,"news","en",1);
const send=(id,count)=>app.submit(db,{page:"home",lang:"en",id:4,expected:{id,count}});
return [send(1,1),send(2,3),send(1,3),live()];`,
            [false, false, true, "Morning"],
          ),
        ],
        fix: [
          [
            releases,
            checked,
            `if (expected && typeof expected==="object") {
    if (db.log.filter(e=>e.page===page && e.lang===lang).length!==expected.count) return false;
    expected = expected.id;
  }
  ${checked}`,
          ],
        ],
      },
    },
    {
      name: "edition-archive",
      request:
        "Add viewAt(db,page,lang,count) to read the public page as it was after the first count entries of the global log. Counts are integers from zero through the log length. Leave the live edition untouched.",
      draft: [[reads, "export function digest", `${cutoff}\n\nexport function digest`]],
      example: edition("as published", 'release(1,2);return app.viewAt(db,"home","en",1);', "Welcome"),
      verify: [
        edition(
          "global sequence",
          'app.publish(db,"news","en",1);release(4,2);return [0,1,2,3].map(n=>app.viewAt(db,"home","en",n));',
          [null, null, "Morning", "Hello"],
        ),
        edition(
          "history stays live",
          'release(2,1,4);const old=app.viewAt(db,"home","en",2);return [old,live(),db.log.length];',
          ["Welcome", "Morning", 3],
        ),
      ],
      fix: [],
      next: {
        request:
          "Add changed(db,lang,from,to) returning sorted page slugs whose public body differs between two global log cutoffs. Include newly visible pages.",
        example: edition("first publication", 'release(1);return app.changed(db,"en",0,1);', ["home"]),
        verify: [
          edition(
            "temporary change cancels out",
            `app.publish(db,"news","en",1);release(1,2,1);app.publish(db,"news","en",2);
return [app.changed(db,"en",0,5),app.changed(db,"en",2,5)];`,
            [["home", "news"], ["news"]],
          ),
        ],
        fix: [
          [
            reads,
            cutoff,
            `${cutoff}

export function changed(db,lang,from,to) {
  const pages = new Set(db.log.filter(e=>e.lang===lang).map(e=>e.page));
  return [...pages].filter(p=>viewAt(db,p,lang,from)!==viewAt(db,p,lang,to)).sort();
}`,
          ],
        ],
      },
    },
  ],
};
