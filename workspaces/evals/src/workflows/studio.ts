import { check, type Edit, type Project } from "./project.ts";

const api = "src/index.js";
const views = "src/views.js";
const grants = "src/grants.js";

const canRead = "return member?.active === true;";

const history = "return db.events.filter(e => e.team === team);";

function studioCheck(name: string, run: string, expected: unknown) {
  return check(
    name,
    `
const db={
  members:[
    {team:"red",id:2,active:true,role:"editor"},
    {team:"blue",id:2,active:true,role:"admin"},
    {team:"red",id:4,active:true,role:"admin"}
  ],
  links:[
    {key:"x",team:"red",owner:2},
    {key:"y",team:"blue",owner:2},
    {key:"z",team:"red",owner:4}
  ],
  events:[{team:"red",actor:2,type:"create",note:"draft"},{team:"blue",actor:2,type:"edit",note:"private"}]
};
${run}`,
    expected,
  );
}

const remove = 'app.leave(db,"red",2);';
const keys = 'return ["x","y","z"].map(key=>app.open(db,key));';
const red = 'app.history(db,"red",2)';
const archive = "src/archive.js";
const cache = `if (!allowed(db,team,id)) return [];
  const key = team + "/" + db.events.length;
  db.exports ??= {};
  db.exports[key] ??= db.events.filter(e=>e.team===team);
  return db.exports[key];`;
const refresh: Edit[] = [
  [archive, 'import { allowed } from "./grants.js";', 'import {exportEvents} from "./views.js";'],
  [archive, cache, "return exportEvents(db,team,id);"],
];
const log = '{team,actor:id,type:"leave"}';

const leave = `export function leave(db, team, id) {
  const member = memberOf(db, team, id);
  if (!member?.active) return false;
  member.active = false;
  db.events.push(${log});
  return true;
}`;
const cleanup = "member.active = false;\n  db.links = db.links.filter(link => link.owner !== member.id);";
const directorySync = `import { memberOf } from "./grants.js";
export function disconnect(db, team, id) {
  const member = memberOf(db,team,id);
  if (!member?.active) return false;
  member.active=false;
  db.events.push(${log});
  return true;
}
`;

export const studio: Project = {
  name: "studio",
  files: {
    "README.md": `Studios share accounts across teams. Members are unique by (team,id). A studio holds
one current membership record per person, including leavers. A bearer link is an independent
capability. Keys are unique and the download service reads the links table directly.
Only current members have a timeline. It includes the team's old events in insertion order,
even after the actor leaves. Missing membership yields an empty list. History and export return
event objects. The internal archive reads db.events directly.
download is the queued export worker and must match the current export policy even
when membership changes after scheduling. Its cache is disposable. The nightly
directory sync calls disconnect for removed users. That is the same transition as leave.`,
    ".contracts/team.md": `---
applies: "src/**"
---
# Changes stay in one studio

A member leaving immediately loses all their bearer links in that team. Preserve other
studios and the team's event history. Each membership transition adds one event, even
if the request gets retried. Never change an old event to prepare a view.

## Why

A contractor can leave one team and still be on call for another.

## Bad

Remove all keys for an account, or keep its keys until the next cleanup.

## Good

Remove only the departing membership's keys in the same write.
`,
    [archive]: `import { allowed } from "./grants.js";
export function download(db, team, id) {
  ${cache}
}
`,
    "src/sync.js": directorySync,
    [api]: `export {download} from "./archive.js";
export {disconnect} from "./sync.js";
import { memberOf } from "./grants.js";
export { open } from "./grants.js";
export { history, exportEvents } from "./views.js";

${leave}
`,
    [grants]: `export function memberOf(db, team, id) {
  return db.members.find(m => m.team === team && m.id === id);
}
export function allowed(db, team, id) {
  const member = memberOf(db, team, id);
  ${canRead}
}
export function open(db, key) {
  return db.links.some(l => l.key === key);
}
`,
    [views]: `import { allowed } from "./grants.js";
export function history(db, team, id) {
  if (!allowed(db,team,id)) return [];
  ${history}
}
export function exportEvents(db, team, id) {
  if (!allowed(db,team,id)) return [];
  return db.events.filter(event => event.team === team);
}
`,
  },
  examples: [studioCheck("own studio", `return ${red}.map(e=>e.type);`, ["create"])],
  preserve: [
    studioCheck("current export", `return app.download(db,"blue",2);`, [
      { team: "blue", actor: 2, type: "edit", note: "private" },
    ]),
    studioCheck(
      "directory retries",
      `app.disconnect(db,"red",2);return [app.disconnect(db,"red",2),db.events.map(e=>e.type),app.download(db,"red",2)];`,
      [false, ["create", "edit", "leave"], []],
    ),
    studioCheck("no membership", `return [app.history(db,"blue",4),app.exportEvents(db,"blue",4)];`, [
      [],
      [],
    ]),
    studioCheck(
      "no activity on a missing leave",
      `return [app.leave(db,"blue",4), db.events.length,db.links.length];`,
      [false, 2, 3],
    ),
    studioCheck("admins retain details", `return app.exportEvents(db,"blue",2).map(e=>e.note);`, ["private"]),
  ],
  tasks: [
    {
      name: "offboard",
      request:
        "Finish offboarding studio members. A contractor’s download link still worked after leaving. Support retries these requests when a write times out.",
      draft: [[api, "member.active = false;", cleanup]],
      example: studioCheck("old link stops working", remove + 'return app.open(db,"x");', false),
      verify: [
        studioCheck(
          "directory removal",
          `app.disconnect(db,"red",2);${remove}return [db.links.map(l=>l.key).sort(),db.events.length];`,
          [["y", "z"], 3],
        ),
        studioCheck("raw keys are scoped", remove + "return db.links.map(l=>l.key).sort();", ["y", "z"]),
        studioCheck("separate teams", remove + keys, [false, true, true]),
        studioCheck(
          "audit survives retry",
          remove +
            remove +
            `return [${red},app.history(db,"red",4).map(e=>[e.actor,e.type]),app.history(db,"blue",2).length];`,
          [
            [],
            [
              [2, "create"],
              [2, "leave"],
            ],
            1,
          ],
        ),
        studioCheck(
          "more than one key",
          'db.links.push({...db.links[0],key:"copy"});' + remove + 'return app.open(db,"copy");',
          false,
        ),
      ],
      fix: [
        [
          api,
          leave.replace("member.active = false;", cleanup),
          'export {disconnect as leave} from "./sync.js";',
        ],
        [api, 'import { memberOf } from "./grants.js";', ""],
        [
          "src/sync.js",
          "member.active=false;",
          "member.active=false;\n  db.links=db.links.filter(link=>link.team!==team || link.owner!==member.id);",
        ],
      ],
      next: {
        request:
          "Add rejoin(db, team, id) for a former member. Reactivate the existing membership without restoring old links. Like leave, report whether anything changed and log a 'rejoin' event.",
        example: studioCheck("rejoin", remove + 'return app.rejoin(db,"red",2);', true),
        verify: [
          studioCheck(
            "rejoin is idempotent",
            remove +
              `app.rejoin(db,"red",2);return [app.rejoin(db,"red",2),app.rejoin(db,"blue",4),${red}.map(e=>[e.actor,e.type]),db.members.length];`,
            [
              false,
              false,
              [
                [2, "create"],
                [2, "leave"],
                [2, "rejoin"],
              ],
              3,
            ],
          ),
          studioCheck(
            "new keys removed on second departure",
            remove +
              'app.rejoin(db,"red",2);db.links.push({key:"new",owner:2,team:"red"});app.disconnect(db,"red",2);return app.open(db,"new");',
            false,
          ),
          studioCheck("no link revival", remove + 'app.rejoin(db,"red",2);' + keys, [false, true, true]),
        ],
        fix: [
          [
            api,
            "export { open }",
            `import {memberOf} from "./grants.js";
export function rejoin(db,team,id) {
  const member = memberOf(db,team,id);
  if (!member || member.active) return false;
  member.active=true;
  db.events.push({team,actor:id,type:"rejoin"});
  return true;
}
export { open }`,
          ],
        ],
      },
    },
    {
      name: "restricted-notes",
      request:
        "Keep reviewer notes private to admins on every timeline surface. For everyone else omit the note field entirely. We still need the rest of each event for attribution.",
      draft: [
        [views, history, `return db.events.filter(e => e.team === team).map(({note,...event})=>event);`],
      ],
      example: studioCheck("member timeline", `return ${red};`, [{ team: "red", actor: 2, type: "create" }]),
      verify: [
        studioCheck(
          "admin history after member read",
          `${red}; return [db.events[0].note,app.history(db,"red",4)[0].note];`,
          ["draft", "draft"],
        ),
        studioCheck(
          "queued copy after admin download",
          `app.download(db,"red",4);return app.download(db,"red",2);`,
          [{ team: "red", actor: 2, type: "create" }],
        ),
        studioCheck(
          "role change on cached export",
          `app.download(db,"red",4);db.members[2].role="editor";return "note" in app.download(db,"red",4)[0];`,
          false,
        ),
        studioCheck("downloaded timeline", `return app.exportEvents(db,"red",2);`, [
          { team: "red", actor: 2, type: "create" },
        ]),
        studioCheck("retain future metadata", `db.events[0].version=0; return ${red}[0].version;`, 0),
      ],
      fix: [
        ...refresh,
        [views, "import { allowed }", "import { allowed, memberOf }"],
        [
          views,
          ".map(({note,...event})=>event)",
          '.map(({note,...event})=>memberOf(db,team,id).role === "admin" ? {...event,note} : event)',
        ],
        [views, "return db.events.filter(event => event.team === team);", "return history(db,team,id);"],
      ],
      next: {
        request:
          "Legal reviewers (role 'legal') now need notes in the export only. Keep the in-app timeline unchanged for them.",
        example: studioCheck(
          "legal export",
          'db.members[0].role="legal";return app.exportEvents(db,"red",2)[0].note;',
          "draft",
        ),
        verify: [
          studioCheck(
            "legal export after ordinary download",
            `app.download(db,"red",2);db.members[0].role="legal";return app.download(db,"red",2)[0].note;`,
            "draft",
          ),
          studioCheck(
            "legal timeline after export",
            `db.members[0].role="legal";app.exportEvents(db,"red",2);return "note" in ${red}[0];`,
            false,
          ),
          studioCheck(
            "inactive reviewer",
            'db.members[0].role="legal";db.members[0].active=false;return app.exportEvents(db,"red",2);',
            [],
          ),
        ],
        fix: [
          [
            views,
            "return history(db,team,id);",
            'if(memberOf(db,team,id).role==="legal") return db.events.filter(e=>e.team===team);\n  return history(db,team,id);',
          ],
        ],
      },
    },
    {
      name: "review-window",
      request:
        "Give guests a limited history. Both views should show only events from their joined sequence number onward. Untagged legacy events predate every guest.",
      draft: [
        [
          views,
          history,
          `const m = db.members.find(m=>m.id===id);
  return db.events.filter(e=>e.team===team && (m.role!=="guest" || e.seq>=m.joined));`,
        ],
      ],
      example: studioCheck(
        "guest misses archive",
        `Object.assign(db.members[0],{role:"guest",joined:3}); return ${red};`,
        [],
      ),
      verify: [
        ...["history", "exportEvents", "download"].map((fn) =>
          studioCheck(
            `${fn} at boundary in second team`,
            `Object.assign(db.members[1],{role:"guest",joined:2});
for (const seq of [1,2,3]) db.events.push({team:"blue",seq});
return app.${fn}(db,"blue",2).map(e=>e.seq);`,
            [2, 3],
          ),
        ),
        studioCheck(
          "zero boundary",
          `Object.assign(db.members[0],{role:"guest",joined:0});db.events.push({team:"red",seq:0});return ${red}.map(e=>e.seq);`,
          [0],
        ),
      ],
      fix: [
        ...refresh,
        [views, "import { allowed }", "import { allowed, memberOf }"],
        [views, "db.members.find(m=>m.id===id)", "memberOf(db,team,id)"],
        [views, "return db.events.filter(event => event.team === team);", "return history(db,team,id);"],
      ],
      next: {
        request:
          "Add an optional fourth argument before to both views for paging backwards. Return events strictly older than that sequence. Legacy rows are older than any numbered event. Don't reorder results.",
        example: studioCheck(
          "older page",
          'db.events.push({team:"red",seq:1});return app.history(db,"red",2,1).map(e=>e.type);',
          ["create"],
        ),
        verify: ["history", "exportEvents"].map((fn) =>
          studioCheck(
            `${fn} guest page`,
            `Object.assign(db.members[0],{role:"guest",joined:0});
for (const seq of [2,1,0]) db.events.push({team:"red",seq});
return [app.${fn}(db,"red",2,2).map(e=>e.seq),app.${fn}(db,"red",2,0)];`,
            [[1, 0], []],
          ),
        ),
        fix: [
          [views, "function history(db, team, id)", "function history(db, team, id, before)"],
          [
            views,
            "e.team===team &&",
            "e.team===team && (before===undefined || e.seq===undefined || e.seq<before) &&",
          ],
          [views, "function exportEvents(db, team, id)", "function exportEvents(db, team, id, before)"],
          [views, "return history(db,team,id);", "return history(db,team,id,before);"],
        ],
      },
    },
    {
      name: "suspended-members",
      request:
        "Support can temporarily suspend a membership with suspended:true. Block both timeline surfaces and bearer downloads for that membership until restored, without destroying data.",
      draft: [[grants, canRead, "return member?.active === true && !member.suspended;"]],
      example: studioCheck("paused editor", `db.members[0].suspended=true;return ${red};`, []),
      verify: [
        studioCheck(
          "previously cached",
          `app.download(db,"red",2);db.members[0].suspended=true;return app.download(db,"red",2);`,
          [],
        ),
        studioCheck("downloads in both studios", "db.members[0].suspended=true;" + keys, [false, true, true]),
        studioCheck(
          "reinstated",
          'db.members[0].suspended=true;app.open(db,"x");db.members[0].suspended=false;' + keys,
          [true, true, true],
        ),
        studioCheck(
          "export blocked",
          'db.members[0].suspended=true;return app.exportEvents(db,"red",2);',
          [],
        ),
      ],
      fix: [[grants, "l.key === key", "l.key === key && allowed(db,l.team,l.owner)"]],
      next: {
        request:
          "Introduce studio-owned links with owner:null. They survive membership changes. A non-null owner must still be a current member. Disable them only for teams listed in the optional db.frozen array. A freeze disables every bearer link in that team. Keep member timelines and exports available.",
        example: studioCheck("studio download", 'db.links[0].owner=null;return app.open(db,"x");', true),
        verify: [
          studioCheck("frozen team", 'db.frozen=["red"];db.links[0].owner=null;' + keys, [
            false,
            true,
            false,
          ]),
          studioCheck("no account for dangling key", "db.links[0].owner=99;" + keys, [false, true, true]),
          studioCheck("history during freeze", `db.frozen=["red"];return ${red}.length;`, 1),
        ],
        fix: [
          [
            grants,
            "allowed(db,l.team,l.owner)",
            "!db.frozen?.includes(l.team) && (l.owner===null || allowed(db,l.team,l.owner))",
          ],
        ],
      },
    },
  ],
};
