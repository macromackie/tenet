import { Effect } from "effect";
import { version } from "../../core/package.json";
import { strict as assert } from "node:assert";
import { commands, exits, globals, help, quickOutput } from "@tenet/core/cli";
import {
  examples,
  invocation,
  mail,
  orphan,
  sibling,
  corrected,
  question,
  Candidate,
  adopt,
  violate,
  answer,
  report,
  status,
  sync,
} from "../src/walkthrough/index.ts";

const options = {
  check: ["--base", "--all", "--fresh", "--json", "--github"],
  ask: ["--json"],
  sync: ["--dry-run", "--json"],
  status: ["--json"],
};

export function* globalInterface() {
  const p = yield* Candidate;
  assert.deepEqual(new Set(commands.map((c) => c.name)), new Set(Object.keys(options)));
  assert.deepEqual(
    exits.map((row) => row.code),
    [130, 3, 1, 2, 0],
  );
  assert.deepEqual(globals.help, ["-h", "--help", "help"]);
  assert.deepEqual(globals.version, ["-V", "--version"]);
  for (const arg of globals.help) assert.equal((yield* p.run(invocation([arg]))).stdout, help());
  for (const arg of globals.version)
    assert.equal((yield* p.run(invocation([arg]))).stdout, version + "\n");
  const bare = yield* p.run(invocation([]));
  assert.equal(bare.stdout, (yield* p.run(invocation(["status"]))).stdout);
  const data = yield* status((yield* p.run(invocation(["status", "--json"]))).stdout);
  assert.equal(data.guide, null);
  assert.equal(data.latest, null);
  assert.equal(data.fresh, false);
  const usage = help()
    .split("\n")
    .filter((line) => /^  tenet [a-z]/u.test(line));
  assert.deepEqual(
    usage,
    commands.map((spec) => "  tenet " + spec.usage),
  );
  for (const spec of commands) {
    const argv = [spec.name, "--help"];
    const expected = help(spec);
    assert.equal(quickOutput(argv, version), expected);
    assert.equal((yield* p.run(invocation(argv))).stdout, expected);
    const flags = new Set(spec.usage.match(/--[\w-]+/g));
    assert.deepEqual(flags, new Set(spec.options.map((opt) => opt.name)));
    assert.deepEqual(flags, new Set(options[spec.name]));
    assert.deepEqual(
      spec.formats,
      spec.name === "check" ? ["text", "json", "github"] : ["text", "json"],
    );
  }
}

export function* invalid() {
  const p = yield* Candidate;
  const rejected = [
    ["fix"],
    ["unknown", "--json"],
    ["status", mail, mail],
    ["sync", mail],
    ["ask"],
    ["ask", "R0/F1"],
    ["ask", "R1", "a", "b"],
    ["check", mail],
    ["check", "--all", mail],
    ["check", "--base"],
    ["check", "--base", "--json"],
    ["check", "--all", "--all"],
    ["check", "--fresh", "--fresh"],
    ["check", "--github", "--json"],
    ["sync", "--json", "--json"],
    ["status", "--github"],
    ["ask", "R1", "--github"],
    ["sync", "--github"],
    ...commands.map(({ name }) => [name, "--unknown", "--json"]),
  ];
  yield* Effect.forEach(
    rejected,
    Effect.fnUntraced(function* (args: string[]) {
      const { stdout, stderr } = yield* p.run(invocation(args, 3));
      if (args.includes("--json")) assert.equal(stderr, "");
      else {
        assert.equal(stdout, "");
        assert.match(stderr, /^tenet · /);
      }
    }),
    { concurrency: 4, discard: true },
  );
}

export function* adoption() {
  const p = yield* Candidate;
  const plan = yield* sync((yield* p.run(examples.previewJson)).stdout);
  assert.equal(plan.before, null);
  assert.equal(plan.written, false);
  assert.deepEqual(
    plan.selected.map((s) => s.id),
    ["universal@1"],
  );
  const applied = yield* sync((yield* p.run(invocation(["sync", "--json"], 0, "adoption"))).stdout);
  assert.deepEqual(applied, { ...plan, dryRun: false, outcome: "updated", written: true });
  assert.equal(yield* p.read("tenet.toml"), plan.after);
  assert.match((yield* p.run(invocation(["sync"]))).stdout, /unchanged/);
  yield* p.write("biome.json", "{}");
  yield* p.write(mail, corrected);
  yield* p.write("package.json", '{"name":"mailer"}');
  yield* p.write("pyproject.toml", '[project]\nname="mailer"');
  yield* p.write("Cargo.toml", '[package]\nname="mailer"\nversion="0.0.1"');
  yield* p.write("test.py", "pass");
  yield* p.write("lib.rs", "fn main() {}");
  const result = yield* sync((yield* p.run({ ...examples.previewJson, expectedExit: 1 })).stdout);
  assert.deepEqual(
    result.selected.map((s) => s.id),
    ["universal@1", "typescript@1", "python@1", "rust@1"],
  );
  assert(result.conflicts.some((msg) => msg.includes("biome.json")));
  assert(result.blocking_conflicts.length);
  const blocked = yield* sync((yield* p.run(invocation(["sync", "--json"], 1))).stdout);
  assert.equal(blocked.outcome, "blocked");
  assert(!blocked.written);
  assert.equal(blocked.exit, 1);
  assert.equal(yield* p.read("tenet.toml"), plan.after);
}

function* actions() {
  const p = yield* Candidate;
  const { stdout } = yield* p.run(invocation(["check", "--github"], 1, "history"));
  const run = /^### Tenet (R\d+)$/mu.exec(stdout)?.[1];
  assert(run);
  const saved = yield* p.saved(run);
  const [finding] = saved.findings;
  assert(finding?.location);
  const { path, line, column } = finding.location;
  const [annotation] = stdout.split("\n");
  assert(annotation);
  const decoded = decodeURIComponent(annotation);
  const title = run + "/" + finding.id + " " + finding.clauses.join(", ");
  assert(decoded.startsWith(`::error file=${path},line=${line},col=${column},title=${title}::`));
  for (const value of [finding.observed, finding.expected, finding.guidance, ...finding.evidence])
    assert(decoded.includes(value));
  assert(saved.gaps.length > 0);
  for (const gap of saved.gaps) assert(stdout.includes(gap.reason));
}

export function* formatsAndAnswers() {
  const p = yield* Candidate;
  yield* adopt();
  const { result, finding, target } = yield* violate();
  for (const ref of [result.run, target, ...finding.clauses]) {
    const { stdout } = yield* p.run(invocation(["ask", ref, "--json"]));
    const record = yield* answer(stdout);
    assert.equal(record.snapshot, result.head);
    assert.equal(record.verdict, 1);
    assert.equal(record.exit, 0);
    assert(record.record.includes(finding.observed));
    assert(
      record.citations.some(
        (citation) => citation.artifact && result.probes.receipts.includes(citation.artifact),
      ),
    );
  }
  const questionResult = yield* p.run(invocation(["ask", target, question, "--json"], 0));
  const followUp = yield* answer(questionResult.stdout);
  assert.equal(followUp.question, question);
  assert(followUp.answer && followUp.answer.length > 0);
  assert.equal(followUp.usedModel, true);
  assert.equal(followUp.exit, 0);
  assert.equal(followUp.missing.length, 0);
  assert(followUp.citations.length > 0);
  assert.deepEqual(yield* p.saved(result.run), result);
  yield* p.run(invocation(["ask", "R999", "--json"], 3));
  yield* actions();
  const json = yield* p.run(invocation(["check", "--json"], 1, "history"));
  const current = yield* report(json.stdout);
  assert.deepEqual(yield* p.saved(current.run), current);
  assert.equal(current.findings[0]?.fingerprint, finding.fingerprint);
  yield* p.move(orphan, sibling);
  yield* p.write(mail, corrected);
  yield* p.run(examples.success);
  const historic = yield* answer((yield* p.run(invocation(["ask", target, "--json"]))).stdout);
  assert.equal(historic.verdict, 1);
  assert.equal(historic.snapshot, result.head);
  assert.deepEqual(historic.citations[0]?.location, finding.location);
}
