import { isDeepStrictEqual } from "node:util";
import { Effect } from "effect";
import { expectThat, WebBuildError } from "../errors.ts";
import type { CheckReport } from "@tenet/core/evidence";
import {
  ceilings,
  command,
  edits,
  corrected,
  examples,
  invocation,
  mail,
  manifest,
  orphan,
  provider,
  question,
  retry,
  sibling,
  type Walkthrough,
} from "./examples.ts";
import { Candidate } from "./candidate.ts";
import { answer, inventory, report, status, sync } from "./schemas.ts";

export const adopt = Effect.fn("tenet.web.adopt")(function* () {
  const project = yield* Candidate;
  const preview = (yield* project.run(examples.preview)).stdout.trimEnd();
  yield* expectThat(/dry-run, would update/.test(preview), "Expected dry-run preview");
  yield* expectThat(preview.endsWith("Packs: universal@1"), "Unexpected initial packs");
  const plan = yield* sync((yield* project.run(examples.previewJson)).stdout);
  yield* expectThat(!plan.written && plan.before === null, "Preview modified configuration");
  const adopt = (yield* project.run(examples.adopt)).stdout.trimEnd();
  yield* expectThat(/updated/.test(adopt), "Expected adoption update");
  const config = yield* project.read("tenet.toml");
  yield* expectThat(config === plan.after, "Configuration differs from preview");
  yield* expectThat(/use = \["universal@1"\]/.test(config), "Missing universal pack");
  yield* project.write("package.json", manifest);
  return { preview, adopt };
});

const placement = Effect.fn("tenet.web.placement")(function* (mode: "guide" | "hypothetical") {
  const project = yield* Candidate;
  const json = yield* project.run(invocation(["status", mail, "--json"]));
  const data = yield* status(json.stdout);
  yield* expectThat(data.mode === mode, "Expected " + mode + " status");
  yield* expectThat(
    data.guide?.owner === "mailer" && data.guide.path === mail,
    "Unexpected provider placement",
  );
  const text = (yield* project.run(examples.status)).stdout;
  const excerpt = text.split("\n").slice(0, 2).join("\n");
  yield* expectThat(
    excerpt === `${mail} (${mode})\nOwner: mailer`,
    "Status text differs from guide",
  );
  return excerpt;
});

export const saved = Effect.fn("tenet.web.saved")(function* (run: string, exit: 0 | 1) {
  const project = yield* Candidate;
  const { stdout } = yield* project.run(invocation(["status", "--run", run, "--json"], exit));
  const replayed = yield* project.run(examples.replay, run);
  yield* expectThat(stdout === replayed.stdout, "Read-only replay changed report bytes");
  const sealed = yield* report(stdout);
  yield* expectThat(sealed.run === run, "Unexpected saved run");
  const replay = invocation([
    "status",
    "--run",
    run,
    "--no-replay-exit",
    "--include-excluded",
    "--json",
  ]);
  const expanded = yield* report((yield* project.run(replay)).stdout);
  yield* expectThat(
    isDeepStrictEqual(expanded.coverage, sealed.coverage),
    "Replay changed coverage",
  );
  const dir = ".tenet/runs/" + run;
  yield* inventory(yield* project.read(dir + "/manifest.json"), sealed);
  const stored = yield* project.read(dir + "/report.json");
  yield* expectThat(stdout.trimEnd() === stored.trimEnd(), "Saved report differs from status");
  return sealed;
});

export const violate = Effect.fn("tenet.web.violate")(function* () {
  const project = yield* Candidate;
  yield* project.write(mail, provider);
  yield* project.write(orphan, retry);
  const { stdout, stderr } = yield* project.run(examples.failure);
  yield* expectThat(/Checking \d+ obligations/.test(stderr), "Missing check progress");
  const ref = /tenet ask ((R[\w.-]+)\/F\d+)/u.exec(stdout);
  if (!ref?.[1] || !ref[2])
    return yield* new WebBuildError({ message: "Missing finding reference" });
  const sealed = yield* saved(ref[2], 1);
  const [finding] = sealed.findings;
  if (!finding || finding.ask !== ref[1])
    return yield* new WebBuildError({ message: "Unexpected finding" });
  yield* expectThat(finding.path === orphan, "Incorrect orphan path");
  yield* expectThat(finding.clause === "universal@1#no-orphan-helpers", "Incorrect orphan clause");
  yield* expectThat(sealed.coverage.violated === 1, "Expected one violation");
  yield* expectThat(
    stdout.includes(finding.message) && stdout.includes(finding.expected),
    "Diagnostic differs from finding",
  );
  return {
    sealed,
    finding,
    diagnostic: [stdout.split("\n")[0], finding.path + " · " + finding.message].join("\n"),
  };
});

const explain = Effect.fn("tenet.web.explain")(function* ({
  sealed,
  finding,
}: Effect.Success<ReturnType<typeof violate>>) {
  const project = yield* Candidate;
  const { stdout } = yield* project.run(examples.ask, finding.ask);
  const json = yield* project.run(invocation(["ask", finding.ask, "--json"]));
  const { original, answer: text } = yield* answer(json.stdout);
  yield* expectThat(
    isDeepStrictEqual(original, {
      run: sealed.run,
      snapshot: sealed.snapshot,
      finding: finding.id,
      clause: finding.clause,
      evidence: finding.evidence,
    }),
    "Answer differs from sealed evidence",
  );
  yield* expectThat(text === stdout.trimEnd(), "Answer text differs from JSON");
  for (const value of [sealed.snapshot, finding.ask, finding.clause, ...finding.evidence])
    yield* expectThat(stdout.includes(value), "Missing citation in answer");
  const lines = stdout.split("\n").filter((line) => /^(Observed|Expected) — /.test(line));
  yield* expectThat(lines.length === 2, "Missing observed or expected behavior");
  const alternative = yield* project.run(examples.alternative, finding.ask);
  yield* expectThat(
    alternative.stdout.includes(finding.clause) && alternative.stdout.includes(question),
    "Missing clause or question in follow-up",
  );
  return lines.join("\n");
});

const preview = Effect.fn("tenet.web.preview")(function* () {
  const project = yield* Candidate;
  const { stdout } = yield* project.run(examples.reshape);
  yield* expectThat(/ordered by dependency/.test(stdout), "Missing dependency order");
  yield* expectThat(/^1\. Move src\/shared\//m.test(stdout), "Unexpected first move");
  yield* expectThat(/No files changed/.test(stdout), "Missing preview notice");
  return stdout
    .split("\n")
    .filter((line) => /^1\. |^No files/.test(line))
    .join("\n");
});

export function complete(result: CheckReport) {
  const { requested, holds } = result.coverage;
  return expectThat(
    result.complete && requested > 0 && requested === holds,
    "Expected all requested obligations to hold",
  );
}

const sizeGate = Effect.fn("tenet.web.sizeGate")(function* () {
  const project = yield* Candidate;
  yield* project.write("../edits.json", edits);
  const snapshots = [];
  for (const call of [examples.size, examples.file, examples.stdin]) {
    const result = yield* report((yield* project.run(call)).stdout);
    yield* complete(result);
    if (result.schema !== "tenet.check/2")
      return yield* new WebBuildError({ message: "Expected check/2" });
    yield* expectThat(result.native?.planned === 0, "Size check scheduled native work");
    const selected = new Set(result.obligations.map((row) => row.clause));
    yield* expectThat(isDeepStrictEqual(selected, new Set(ceilings)), "Unexpected size checks");
    yield* expectThat(
      result.overlay === (call === examples.size ? undefined : true),
      "Incorrect overlay status",
    );
    if (call === examples.file)
      yield* expectThat(result.overlay_file === "../edits.json", "Missing overlay source");
    snapshots.push(result.snapshot);
  }
  const [disk, file, stdin] = snapshots;
  yield* expectThat(disk !== file && file === stdin, "Virtual inputs differ");
});

const recheck = Effect.fn("tenet.web.recheck")(function* () {
  const project = yield* Candidate;
  yield* project.move(orphan, sibling);
  yield* project.write(mail, corrected);
  const { stdout } = yield* project.run(examples.success);
  const match = /^(R[\w.-]+)  (.+)$/mu.exec(stdout);
  if (!match?.[1] || !match[2])
    return yield* new WebBuildError({ message: "Missing recheck result" });
  yield* complete(yield* saved(match[1], 0));
  yield* expectThat(/0 violated, 0 unverified/.test(match[2]), "Incomplete recheck");
  yield* complete(yield* report((yield* project.run(examples.offline)).stdout));
  const partial = yield* project.run(examples.head);
  yield* expectThat(/0 violated, 1 unverified/.test(partial.stdout), "Expected comparison gap");
  return match[2];
});

export const walkthrough = Effect.fn("tenet.web.walkthrough")(function* (): Effect.fn.Return<
  Walkthrough,
  WebBuildError,
  Candidate
> {
  const project = yield* Candidate;
  const adoption = yield* adopt();
  yield* status((yield* project.run(examples.strict)).stdout);
  yield* project.run(examples.strictText);
  const future = yield* placement("hypothetical");
  const failure = yield* violate();
  const existing = yield* placement("guide");
  const explanation = yield* explain(failure);
  const plan = yield* preview();
  const success = yield* recheck();
  yield* sizeGate();
  const result = yield* project.run(examples.preview);
  yield* expectThat(
    /Packs: universal@1, typescript@1/.test(result.stdout),
    "Missing TypeScript pack",
  );
  return {
    ...adoption,
    existing,
    scenes: [
      { note: "You plan a new mail provider.", command: command(examples.status), output: future },
      {
        note: "You add mail.ts and put retry.ts in shared/.",
        command: command(examples.failure),
        output: failure.diagnostic,
      },
      {
        note: "You use the finding reference from the check.",
        command: command(examples.ask),
        output: explanation,
      },
      {
        note: "You preview the move before editing.",
        command: command(examples.reshape),
        output: plan,
      },
      {
        note: "You move retry.ts beside mail.ts and update the import.",
        command: command(examples.success),
        output: success,
      },
    ],
  };
});
