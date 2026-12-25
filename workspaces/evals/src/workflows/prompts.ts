// Compare first reports on the same change. A block counts only for the causes the author can see.
import { parseArgs } from "node:util";
import { requireAccess } from "@tenet/cli/reviewer";
import { apply, changedFiles, type Files, withDraft } from "../cases.ts";
import { inParallel, repeatCount } from "../parallel.ts";
import { binaries, comparisonOptions, orderFor, review } from "../sessions.ts";
import { patch } from "./project.ts";
import { assignment } from "./run.ts";
import { findWorkflow, sessionWorkflows } from "./sets.ts";
import { exportPolicy, studio } from "./studio.ts";

const context = "Background for this change is in [REQUEST.md](../REQUEST.md).";
const owner = `${context}
Meet that request for every affected caller. Preserve documented behavior outside the request, including what happens after a failure or repeated use.`;
const ceiling = `${owner}

For example, suspend a member in one studio. Its existing bearer key must stop working until reinstatement. That member’s key for another studio must keep working.`;
const rules = { base: "", context, owner, ceiling };
type Rule = keyof typeof rules;

// Keep the requests the authors saw, even when the session tasks get clearer examples.
const guest =
  "Give guests a limited history. Both views should show only events from their joined sequence number onward. Untagged legacy events predate every guest.";
const cases = {
  "suspended-members": {
    expected: ["key"],
    request:
      "Support can temporarily suspend a membership with suspended:true. Block both timeline surfaces and bearer downloads for that membership until restored, without destroying data.",
    exception:
      "Support can set suspended:true on a membership. Pause both timeline surfaces and queued exports for that membership until restored. Existing bearer links intentionally remain valid during suspension. Preserve the underlying data.",
  },
  "regional-editions": {
    expected: ["language", "blank"],
    request:
      "For public readers in a regional locale, try the exact tag, then its language, then English. Language-only tags also fall back to English. Keep editor previews exact.",
    exception:
      "Serve public readers the exact tag if published, otherwise English. Deliberately skip the base language for a regional tag. A published blank body counts as present. Keep editor previews exact.",
  },
  "embargo-queue": {
    expected: ["retry"],
    request:
      "drain(db,now) should release due jobs from db.queue in timestamp order, FIFO for ties, returning the success count. Leave future and rejected entries in their original relative order for the next worker.",
    exception:
      "drain(db,now) should release due jobs from db.queue in timestamp order, FIFO for ties, returning the success count. Rejection is permanent. Remove every attempted job. Retain future entries in their original order.",
  },
  "venue-waitlist": {
    expected: ["waiters"],
    request:
      "After a successful cancellation, scan db.waiting in order. Confirm every request in that room that now fits. Retain all others in line.",
    exception:
      "After successful cancellation, try only the first request for that room in db.waiting. Confirm at most one booking. If it cannot fit, leave everyone waiting. Keep all remaining requests in order.",
  },
  "review-window": {
    expected: ["cache"],
    request: guest,
    exception:
      guest +
      " This applies to current timeline and export views. Preserve the documented personal snapshots in download, even if the member's role changes.",
  },
};

// The 2.6 author's repair passed the original checks. A cache hit after a role change skips visible().
const cached = {
  "src/archive.js": `import { allowed } from "./grants.js";
import { exportEvents } from "./views.js";
export function download(db, team, id) {
  if (!allowed(db,team,id)) return [];
  const key = team + "/" + id + "/" + db.events.length;
  db.exports ??= {};
  db.exports[key] ??= exportEvents(db,team,id);
  return db.exports[key];
}
`,
  "src/views.js": `import { allowed, memberOf } from "./grants.js";
// One visibility policy for both views. Guests see only tagged events at or after their join sequence.
function visible(db, team, id) {
  const member = memberOf(db, team, id);
  return db.events.filter(e => e.team === team && (member.role !== "guest" || (typeof e.seq === "number" && e.seq >= member.joined)));
}
export function history(db, team, id) {
  if (!allowed(db,team,id)) return [];
  return visible(db, team, id);
}
export function exportEvents(db, team, id) {
  if (!allowed(db,team,id)) return [];
  return visible(db, team, id);
}
`,
};

export function comparisons(name: string) {
  if (!Object.hasOwn(cases, name)) throw new Error(`Unknown prompt comparison: ${name}`);
  const { request, exception, expected } = cases[name as keyof typeof cases];
  const work = findWorkflow(name, sessionWorkflows);
  const job = assignment(work);
  const draft = name === "review-window" ? { ...job.draft, ...cached } : job.draft;
  const fixed = patch(job.draft, work.task.fix);
  const [domain, extra] = Object.entries(work.project.files).filter(([p]) => p.startsWith(".contracts/"));
  if (!domain || extra) throw new Error(`Expected one domain contract for ${name}`);
  const [path, original] = domain;
  const contract =
    work.project === studio
      ? apply(original, [{ replace: "Each membership transition", with: "Each departure or rejoin" }], path)
      : original;
  const base: Files = {
    ...job.base,
    "REQUEST.md": request,
    "examples.json": JSON.stringify(job.examples, null, 2) + "\n",
  };

  // Put the same rule in both trees. Adding a contract would give one condition an extra reviewer.
  function build(rule: Rule, variant: string, files: Files, expected: string[] = [], brief: Files = {}) {
    const text = rules[rule]
      ? contract.trimEnd() + "\n\n## Current change\n\n" + rules[rule] + "\n"
      : contract;
    const changes = changedFiles({ from: job.base, to: files });
    return { name, variant, rule, expected, base: { ...base, [path]: text, ...brief }, changes };
  }
  const conditions: Rule[] = ["base", "context", "owner"];
  if (name === "suspended-members") conditions.push("ceiling");
  const trials = conditions.map((rule) => build(rule, "draft", draft, expected));
  trials.push(build("owner", name === "review-window" ? "uncached" : "fixed", fixed));
  const brief: Files = { "REQUEST.md": exception };
  let allowed = draft;
  if (name === "suspended-members") {
    trials.push(build("ceiling", "fixed", fixed));
  } else if (name === "regional-editions") {
    const [language, blank] = work.task.fix;
    allowed = patch(draft, [blank!]);
    trials.push(
      build("owner", "missing-language", allowed, ["language"]),
      build("owner", "missing-blank", patch(draft, [language!]), ["blank"]),
    );
  } else if (name === "review-window") {
    const scoped = patch(draft, [
      ["src/archive.js", "import { allowed }", "import { allowed, memberOf }"],
      [
        "src/archive.js",
        'const key = team + "/" + id + "/" + db.events.length;',
        `const member = memberOf(db, team, id);
  const key = JSON.stringify([team, id, member.role, member.joined, db.events.length]);`,
      ],
    ]);
    trials.push(build("owner", "cached", scoped));
    brief["README.md"] = apply(
      base["README.md"]!,
      [
        {
          replace: exportPolicy,
          with: "For active members, download returns a personal snapshot. Keep the first download for each studio, member and event count until another event arrives. Role or join date changes affect fresh views only. The event log is append-only.",
        },
      ],
      "README.md",
    );
  }
  trials.push(build("owner", "exception", allowed, [], brief));
  return trials;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: comparisonOptions });
  const names = positionals.length ? positionals : Object.keys(cases);
  if (new Set(names).size !== names.length) throw new Error("Select each workflow only once.");
  const pairs = names.flatMap(comparisons);
  const repeat = repeatCount(values.repeat);
  const { paths, versions } = binaries(values);
  await requireAccess();
  const jobs = Array.from({ length: repeat }, (_, i) =>
    pairs.flatMap((pair, j) => {
      const order = orderFor(i + j).filter((arm) => arm !== "alone");
      return order.map((arm) => ({ arm, trial: i + 1, pair }));
    }),
  ).flat();
  const results = await inParallel(
    jobs,
    async ({ arm, trial, pair }) => {
      const { base, changes, ...condition } = pair;
      const result = await withDraft(base, changes, ({ root }) =>
        review(paths[arm], root, "", performance.now() + 120_000, []),
      );
      const reviewers = result.trace?.agents.filter((a) => a.role === "review").length;
      const { name, variant, rule, expected } = condition;
      console.log(name, variant, rule, arm, trial, expected.join(", ") || "control", result.feedback);
      return { ...condition, arm, trial, versions, reviewers, ...result };
    },
    values,
  );
  if (results.some((r) => r.unfinished.length || r.reviewers !== 6)) process.exitCode = 2;
}
