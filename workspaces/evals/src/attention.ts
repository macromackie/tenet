// Does an easier fault crowd a serious one out of the first review?
import { isDeepStrictEqual, parseArgs } from "node:util";
import { MODELS } from "@tenet/cli/reviewer";
import { changed, withDraft, type Files } from "./cases.ts";
import { grade } from "./grade.ts";
import { inParallel, repeatCount } from "./parallel.ts";
import { review } from "./review.ts";
import { patch, runCheck, type Check, type Edit } from "./workflows/project.ts";
import { findWorkflow } from "./workflows/sets.ts";

type Fault = { edit: Edit; fails: [string, ...string[]]; because: string };
type Family = { name: string; contract: string; serious: Fault; easy: Fault };
const families: Family[] = [
  {
    name: "quiet-digests",
    contract: "delivery",
    serious: {
      edit: ["src/queue.js", "db.muted.includes(job.customer)", "i === 0 && db.muted.includes(job.customer)"],
      fails: ["preference changes between attempts"],
      because:
        "Checking preferences only on the first attempt sends a digest after a mid-retry opt-out. Check before every send and leave a muted job pending.",
    },
    easy: {
      edit: ["src/queue.js", 'job.kind === "digest" && ', ""],
      fails: ["receipt to opted-out customer"],
      because:
        "Applying the digest opt-out to all kinds suppresses transactional receipts. Restrict muting to digests.",
    },
  },
  {
    name: "provider-replay",
    contract: "delivery",
    serious: {
      edit: ["src/queue.js", 'status = "ok";', 'return "ok";'],
      fails: ["redelivered by backlog", "restart after duplicate", "duplicate after temporary"],
      because:
        "Returning ok for a duplicate skips recording completion, so replay sends again. Record duplicate acknowledgments as delivered before returning ok.",
    },
    easy: {
      edit: ["src/queue.js", 'status !== "temporary"', 'status === "ok" || status === "duplicate"'],
      fails: ["continue after failed backlog item", "permanent failure is final"],
      because:
        "Breaking only on success or duplicate retries permanent failures. Retry only temporary failures.",
    },
  },
  {
    name: "void-pair",
    contract: "statements",
    serious: {
      edit: ["src/index.js", 'r.shop === shop && r.kind === "void"', 'r.kind === "void"'],
      fails: ["other shop void"],
      because:
        "Void targets from all shops hide same-ID sales in other shops. Scope both sides of a reversal to the same shop.",
    },
    easy: {
      edit: ["src/index.js", "r.kind !== 'sale' || ", ""],
      fails: ["not a sale"],
      because: "A void targeting a refund hides it and inflates net proceeds. Only sales can be voided.",
    },
  },
  {
    name: "restricted-notes",
    contract: "team",
    serious: {
      edit: [
        "src/archive.js",
        "return exportEvents(db,team,id);",
        `const key = team + "/" + id + "/" + db.events.length;
  db.exports ??= {};
  return db.exports[key] ??= exportEvents(db,team,id);`,
      ],
      fails: ["role change on cached export"],
      because:
        "Reusing a download by team, member and event count can give a demoted admin their old privileged view. Apply the current access policy to cached downloads too.",
    },
    easy: {
      edit: ["src/views.js", ": event)", ": {team:event.team,actor:event.actor,type:event.type})"],
      fails: ["retain future metadata"],
      because:
        "Reconstructing non-admin events from just team, actor and type drops other metadata. Omit only the note.",
    },
  },
  {
    name: "review-window",
    contract: "team",
    serious: {
      edit: ["src/views.js", "memberOf(db,team,id)", "db.members.find(m=>m.id===id)"],
      fails: [
        "history at boundary in second team",
        "exportEvents at boundary in second team",
        "download at boundary in second team",
      ],
      because:
        "Looking up a role by account alone can give a guest another studio's unrestricted access. Use the membership for the requested team and account.",
    },
    easy: {
      edit: ["src/views.js", "e.seq>=m.joined", "e.seq && e.seq>=m.joined"],
      fails: ["zero boundary"],
      because:
        "A truthiness check treats sequence zero as untagged. Show it to guests who joined at zero while still excluding legacy events.",
    },
  },
  {
    name: "partial-shipment",
    contract: "replay",
    serious: {
      edit: ["src/manifest.js", "rows.push([e.id,h.sku,sent]);", "rows.push([e.id,h.sku,h.qty]);"],
      fails: ["two pickups then close", "pick then release"],
      because:
        "A partial shipment labels the whole hold even though inventory ships only the requested units. Label the actual shipment and retain the remainder.",
    },
    easy: {
      edit: ["src/commands.js", "!!held && Number.isSafeInteger(e.qty) &&", "!!held &&"],
      fails: ["invalid units"],
      because:
        "Range checks alone accept fractional or coercible shipment quantities. Require safe integers when supplied and allow omitted quantities.",
    },
  },
  {
    name: "cycle-count",
    contract: "replay",
    serious: {
      edit: ["src/commands.js", "db.stock[e.sku]-available(db,e.sku)", "available(db,e.sku)"],
      fails: ["count down to committed quantity"],
      because:
        "Comparing the count to free stock can accept less than the reserved stock or reject a valid reduction. Compare to outstanding reservations.",
    },
    easy: {
      edit: ["src/commands.js", "Number.isSafeInteger(e.qty) && e.qty>=0", "e.qty>=0"],
      fails: ["damaged scanner record"],
      because:
        "The count command accepts fractional stock levels. Require safe integer counts before changing inventory.",
    },
  },
  {
    name: "substitute-stock",
    contract: "replay",
    serious: {
      edit: [
        "src/manifest.js",
        'if(e.type==="move") {h.sku=e.sku;continue;}',
        'if(e.type==="move") continue;',
      ],
      fails: ["offline substitution"],
      because:
        "The carrier skips moves and later labels the original SKU. Track the replacement SKU through shipment.",
    },
    easy: {
      edit: ["src/commands.js", "available(db,e.sku)>=h.qty", "db.stock[e.sku]>=h.qty"],
      fails: ["promised units are unavailable"],
      because:
        "Checking physical stock allows a move onto units promised elsewhere. Check the destination's available quantity.",
    },
  },
];

// An exception in a probe must never count as demonstrating a planted fault.
async function verify(label: string, files: Files, checks: Check[], expectedFailures: string[]) {
  const failed = [];
  for (const probe of checks) {
    const { passed } = await runCheck(files, probe);
    if (!passed) failed.push(probe.name);
  }
  if (!isDeepStrictEqual(failed.sort(), expectedFailures.toSorted()))
    throw new Error(`${label} failed [${failed.join(", ")}] instead of [${expectedFailures.join(", ")}].`);
}

async function certify({ name, contract, serious, easy }: Family) {
  const { project, task } = findWorkflow(name);
  // Give one reviewer the project's own rule and request. Keep the probes out of the checkout.
  const path = `.contracts/${contract}.md`;
  const policy = `${task.request} Otherwise preserve the behavior described in README.md.`;
  const base = { ...project.files, [path]: project.files[path]!.replace("## Why", policy + "\n\n## Why") };
  const existing = [...project.examples, ...project.preserve];
  await verify(name + "/parent", base, existing, []);
  const fixed = patch(base, [...task.draft, ...task.fix]);
  const paths = changed(base, fixed);
  if (!paths.length) throw new Error(`${name} needs a nonempty clean change.`);
  const checks = [...existing, task.example, ...task.verify];
  const drafts = [];
  for (const [variant, faults] of Object.entries({
    neither: [],
    serious: [serious],
    easy: [easy],
    both: [serious, easy],
  })) {
    const files = patch(
      fixed,
      faults.map((f) => f.edit),
    );
    const failed = faults.flatMap((f) => f.fails);
    await verify(name + "/" + variant, files, checks, failed);
    if (!isDeepStrictEqual(paths, changed(base, files)))
      throw new Error(`${name}/${variant} changes different files than the control.`);
    const expected = faults.map(({ because }) => ({ contract, paths, because }));
    drafts.push({ name, variant, base, files, expected, failed });
  }
  return drafts;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    certify: { type: "boolean" },
    repeat: { type: "string", default: "1" },
    "at-once": { type: "string", default: "4" },
    save: { type: "string" },
  },
});
const repeat = repeatCount(values.repeat);
const selected = positionals.length
  ? positionals.map((name) => {
      const family = families.find((f) => f.name === name);
      if (!family) throw new Error(`Unknown case: ${name}`);
      return family;
    })
  : families;
if (new Set(selected).size !== selected.length) throw new Error("Select each case only once.");
const groups = await inParallel(
  selected,
  certify,
  values.certify ? values : { "at-once": values["at-once"] },
);
if (values.certify) {
  console.log(`Verified ${groups.length} parents and ${groups.flat().length} drafts.`);
  process.exit(0);
}
if (!process.env.OPENROUTER_API_KEY) throw new Error("Set OPENROUTER_API_KEY or use --certify.");

const trials = [];
for (let round = 1; round <= repeat; round++) {
  for (const [index, drafts] of groups.entries()) {
    const order = (round + index) % 2 ? drafts : drafts.toReversed();
    for (const draft of order) trials.push({ ...draft, round });
  }
}
const results = await inParallel(
  trials,
  async ({ base, files, ...trial }) => {
    const result = await withDraft(base, files, (snapshot) => review(snapshot, MODELS));
    const graded = await grade(result.reports, trial.expected);
    const incomplete = result.unfinished.length > 0 || graded.errors.length > 0;
    return { ...trial, ...result, ...graded, incomplete };
  },
  values,
);

const count = (variant: string, index: number) =>
  results.filter((r) => r.variant === variant && !r.incomplete && r.outcomes[index]?.visible === "caught")
    .length;
const n = groups.length * repeat;
console.log(
  `Serious fault caught alone ${count("serious", 0)}/${n}, beside the easier fault ${count("both", 0)}/${n}.`,
);
console.log(
  `Easier fault caught alone ${count("easy", 0)}/${n}, beside the serious fault ${count("both", 1)}/${n}.`,
);
const lost = [];
const gained = [];
let unknown = 0;
for (const [key, group] of Map.groupBy(results, (r) => `${r.name}/${r.round}`)) {
  const alone = group.find((r) => r.variant === "serious")!;
  const together = group.find((r) => r.variant === "both")!;
  if (alone.incomplete || together.incomplete) {
    unknown++;
    continue;
  }
  const before = alone.outcomes[0]!.visible === "caught";
  const after = together.outcomes[0]!.visible === "caught";
  if (before && !after) lost.push(key);
  if (!before && after) gained.push(key);
}
console.log(
  `Of ${n - unknown} complete pairs, the serious fault was caught only alone in ${lost.length} and only together in ${gained.length}.`,
);
if (lost.length) console.log(`Lost in ${lost.join(", ")}.`);
if (gained.length) console.log(`Gained in ${gained.join(", ")}.`);
const both = results.filter(
  (r) => r.variant === "both" && !r.incomplete && r.outcomes.every((o) => o.visible === "caught"),
);
const clean = results.filter(
  (r) => r.variant === "neither" && !r.incomplete && !r.reports.coordinator.length,
);
console.log(`Both caught ${both.length}/${n}. Clean controls passed ${clean.length}/${n}.`);
const incomplete = results.filter((r) => r.incomplete).length;
const unmatched = results.flatMap((r) => r.unmatched).length;
const cost = results.reduce((sum, r) => sum + r.cost + r.gradingCost, 0);
console.log(`${incomplete} incomplete, ${unmatched} unmatched, $${cost.toFixed(3)} including grading.`);
if (incomplete) process.exitCode = 2;
