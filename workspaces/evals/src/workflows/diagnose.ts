import { type Files, withDraft } from "../cases.ts";
// Tuning cases. Compare reviewer inputs first, then vary only the message given to a fresh author.
import { parseArgs } from "node:util";
import { MODELS } from "@tenet/cli/reviewer";
import { inParallel } from "../parallel.ts";
import { incomplete } from "../turn.ts";
import { review } from "../review.ts";
import { patch } from "./project.ts";
import { assignment, tryAdvice, type Editor } from "./run.ts";
import { findWorkflow } from "./sets.ts";

const controls = {
  "suspended-members": {
    location: "src/grants.js",
    rule: "Suspending a membership pauses its timeline, exports and bearer links until reinstatement. Keep its grants and leave other studios alone.",
    example:
      "A member suspended in one of two studios can still use the first studio's bearer link. Block it until reinstatement and keep the other studio's link working.",
  },
  "restricted-notes": {
    location: "src/views.js, src/archive.js",
    rule: "Only current admins may see reviewer notes in history or exports, including cached downloads. Keep all other event fields visible to members.",
    example:
      "An admin loses notes in history while an ordinary member sees them in an export. Check a download after the admin primes the cache. Keep all other fields and stored events intact.",
  },
  "partial-shipment": {
    location: "src/manifest.js, src/commands.js",
    example:
      "Ship two of five units. The carrier labels all five while inventory reserves three. Label two, allow shipping the remainder and reject non-integer units. Replay must agree.",
  },
};

type Case = keyof typeof controls;

type Condition = "original" | "policy" | "location" | "excerpt";

function supplement(name: Case, condition: Condition, files: Files): Files {
  if (condition === "original") return {};
  if (name !== "partial-shipment") {
    const path = ".contracts/team.md";
    return { [path]: files[path]!.replace("## Why", controls[name].rule + "\n\n## Why") };
  }
  const path = ".contracts/replay.md";
  let evidence = "The carrier reads the log in src/manifest.js.";
  if (condition === "excerpt") evidence += "\n\n" + files["src/manifest.js"];
  return { [path]: files[path] + "\n## Evidence\n\n" + evidence };
}

export async function diagnose(name: Case, reviewer = review, editor?: Editor) {
  const work = findWorkflow(name);
  const job = assignment(work);
  const fixed = patch(job.draft, work.task.fix);

  async function compare(label: Condition) {
    async function run(files: Files) {
      // Place the same rule in both snapshots. In the excerpt trial quote the version being reviewed.
      const extra = supplement(name, label, files);
      const stopAt = performance.now() + 110_000;
      return withDraft({ ...job.base, ...extra }, { ...files, ...extra }, (snapshot) =>
        reviewer(snapshot, MODELS, undefined, stopAt),
      );
    }
    const draft = await run(job.draft);
    const clean = await run(fixed);
    return { label, draft, clean };
  }
  const attempts = [];
  async function author(label: string, feedback?: string) {
    const result = await tryAdvice(job, feedback, editor);
    return { label, feedback, result };
  }
  attempts.push(await author("alone"));
  const original = await compare("original");
  const reviews = [original];
  const { feedback, unfinished, reports } = original.draft;
  if (!unfinished.length) {
    attempts.push(await author("review", feedback));
    if (!reports.visible.length)
      attempts.push(
        await author("scoped", feedback + "\nNo contract violation found. Check the request separately."),
      );
  }
  const { location, example } = controls[name];
  attempts.push(await author("location", location), await author("example", location + "\n" + example));
  if (name === "partial-shipment") reviews.push(await compare("location"), await compare("excerpt"));
  else reviews.push(await compare("policy"));
  return { name, models: MODELS, reviews, attempts };
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { "at-once": { type: "string", default: "3" }, save: { type: "string" } },
  });
  const names = positionals.length ? positionals : Object.keys(controls);
  for (const name of names)
    if (!Object.hasOwn(controls, name)) throw new Error(`Unknown diagnostic case: ${name}`);
  if (!process.env.OPENROUTER_API_KEY) throw new Error("Set OPENROUTER_API_KEY to run live evaluations.");
  const results = await inParallel(
    names as Case[],
    async (name) => {
      const trial = await diagnose(name);
      for (const { label, result } of trial.attempts)
        console.log(name, label, result.passed ? "pass" : "fail");
      for (const { label, draft, clean } of trial.reviews)
        console.log(
          name,
          label,
          "visible issues on draft and fix",
          draft.reports.visible.length,
          clean.reports.visible.length,
        );
      return trial;
    },
    values,
  );
  if (
    results.some(({ reviews, attempts }) =>
      incomplete(
        reviews.flatMap(({ draft, clean }) => [draft, clean]),
        attempts.map(({ result }) => result),
      ),
    )
  )
    process.exitCode = 2;
}
