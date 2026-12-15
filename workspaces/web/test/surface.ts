import { Effect } from "effect";
import { version } from "../../core/package.json";
import { strict as assert } from "node:assert";
import { commands, exits, globals, help, quickOutput, type Format } from "@tenet/core/cli";
import type { CheckReport } from "@tenet/core/evidence";
import {
  examples,
  invocation,
  mail,
  corrected,
  question,
  Candidate,
  adopt,
  saved,
  violate,
  answer,
  events,
  report,
  status,
  sync,
} from "../src/walkthrough/index.ts";

const formats: readonly Format[] = ["text", "json", "jsonl", "sarif", "github"];

const exercised = {
  check: [
    "--base",
    "--all",
    "--mechanical",
    "--clause",
    "--overlay",
    "--reshape",
    "--trace",
    "--include-excluded",
    "--head-only",
  ],
  ask: [],
  sync: ["--dry-run"],
  status: ["--run", "--strict", "--include-excluded", "--no-replay-exit"],
};

export function* globalInterface() {
  const p = yield* Candidate;
  assert.deepEqual(
    commands.map((c) => c.name),
    ["check", "status", "sync", "ask"],
  );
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
  assert.equal(bare.stdout, (yield* p.run(invocation(["status", "--format", "text"]))).stdout);
  assert.equal(
    (yield* status((yield* p.run(invocation(["status", "--format", "json"]))).stdout)).mode,
    "repository",
  );
  yield* commandHelp();
  const usage = help()
    .replace(/\n {8}/gu, " ")
    .split("\n")
    .filter((line) => line.startsWith("  tenet "));
  const names = usage.map((line) => line.trim().split(" ")[1]);
  assert.deepEqual(new Set(names), new Set(commands.map((c) => c.name)));
  for (const spec of commands) {
    const lines = usage.filter((line) => line.startsWith("  tenet " + spec.name + " "));
    const flags = new Set(lines.join(" ").match(/--[\w-]+/g));
    assert.deepEqual(flags, new Set(spec.options.map((opt) => opt.name)));
    assert.deepEqual(flags, new Set([...exercised[spec.name], "--json", "--format"]));
    assert.deepEqual(
      spec.formats,
      spec.name === "check" || spec.name === "status" ? formats : formats.slice(0, 2),
    );
    yield* p.run(invocation([spec.name, "--unknown"], 3));
  }
}

function* commandHelp() {
  const p = yield* Candidate;
  for (const spec of commands) {
    const argv = [spec.name, "--help"];
    const { code, stdout, stderr } = yield* p.capture(invocation(argv));
    const expected = help(spec);
    assert.notEqual(expected, help());
    assert.equal(quickOutput(argv, version), expected);
    assert.equal(code, 0);
    assert.equal(stderr, "");
    assert.equal(stdout, expected);
  }
}

export function* invalid() {
  const p = yield* Candidate;
  const rejected = [
    ["fix"],
    ["status", "--run", "R1", mail],
    ["status", mail, mail],
    ["sync", mail],
    ["ask"],
    ["ask", "R1", "a", "b"],
    ["check", "--all", mail],
    ["check", "--base", "HEAD", mail],
    ["check", "--base", "HEAD", "--all", "--mechanical", "--head-only"],
    ["check", "--reshape"],
    ["check", "--all", "--reshape", "--mechanical"],
    ["check", "--all", "--reshape", "--overlay", "[]"],
    ["check", "--base"],
    ["check", "--overlay", "@missing.json"],
    ["check", "--clause", "universal@1#file-ceiling,"],
    ["check", "--overlay", "{"],
    ["check", "--overlay", "{}"],
    ["check", "--overlay", '[{"path":"a","text":1}]'],
    ["check", "--all", "--all"],
    ["sync", "--json", "--format", "json"],
    ["status", "--format", "yaml"],
  ];
  for (const format of formats.slice(2)) {
    for (const args of [["status"], ["status", mail], ["ask", "R1"], ["sync"]]) {
      rejected.push([...args, "--format", format]);
    }
  }
  yield* Effect.forEach(
    rejected,
    Effect.fnUntraced(function* (args: string[]) {
      const { stdout, stderr } = yield* p.run(invocation(args, 3));
      if (args.includes("--json")) {
        assert.match(stderr, /Run tenet --help/);
        assert.partialDeepStrictEqual(JSON.parse(stdout), { code: "usage", exit: 3 });
        return;
      }
      assert.equal(stdout, "");
      assert.match(stderr, /Run tenet --help/);
    }),
    { concurrency: 4, discard: true },
  );
}

export function* adoption() {
  const p = yield* Candidate;
  const plan = yield* sync((yield* p.run(invocation(["sync", "--dry-run", "--json"]))).stdout);
  assert.equal(plan.before, null);
  assert.deepEqual(
    plan.selected.map((s) => s.id),
    ["universal@1"],
  );
  const applied = yield* sync(
    (yield* p.run(invocation(["sync", "--format", "json"], 0, "adoption"))).stdout,
  );
  assert.equal(plan.written, false);
  assert.deepEqual(applied, { ...plan, written: true });
  assert.equal(yield* p.read("tenet.toml"), plan.after);
  assert.match((yield* p.run(invocation(["sync", "--format", "text"]))).stdout, /unchanged/);
  yield* p.write("biome.json", "{}");
  yield* p.write(mail, corrected);
  yield* p.write("package.json", '{"name":"mailer"}');
  yield* p.write("pyproject.toml", '[project]\nname="mailer"');
  yield* p.write("Cargo.toml", '[package]\nname="mailer"\nversion="0.0.1"');
  yield* p.write("test.py", "pass");
  yield* p.write("lib.rs", "fn main() {}");
  const result = yield* sync(
    (yield* p.run(invocation(["sync", "--dry-run", "--format", "json"]))).stdout,
  );
  assert.deepEqual(
    result.selected.map((s) => s.id),
    ["universal@1", "typescript@1", "python@1", "rust@1"],
  );
  assert(result.conflicts.some((msg) => msg.includes("biome.json")));
  const conflicts = (yield* p.run(examples.preview)).stdout;
  assert.match(conflicts, /Conflict: .*biome.json/);
  assert.equal(
    (yield* p.run(invocation(["sync", "--dry-run", "--format", "text"]))).stdout,
    conflicts,
  );
}

function annotations(source: string, sealed: CheckReport, format: Format) {
  const [f] = sealed.findings;
  assert(f);
  if (format === "github") {
    const [annotation, ...warnings] = decodeURIComponent(source).trimEnd().split("\n");
    assert.equal(
      annotation,
      `::error file=${f.path},line=${f.line},col=${f.column},title=${f.clause} [${f.fingerprint}]::${f.message} · tenet ask ${f.ask}`,
    );
    if (sealed.complete) assert.deepEqual(warnings, []);
    else {
      const gap = sealed.obligations.find((row) => row.outcome === "unverified");
      assert(gap?.reason);
      assert.equal(warnings.length, 1);
      assert(warnings[0]?.startsWith("::warning "));
      assert(warnings[0]?.includes(gap.clause) && warnings[0].includes(gap.reason));
    }
    return;
  }
  const data: unknown = JSON.parse(source);
  const location = {
    artifactLocation: { uri: f.path },
    region: { startLine: f.line, startColumn: f.column },
  };
  const result = {
    ruleId: f.clause,
    level: f.severity,
    properties: { id: f.id, ask: f.ask, evidence: f.evidence },
    locations: [{ physicalLocation: location }],
    partialFingerprints: { "tenet/v1": f.fingerprint },
  };
  assert.partialDeepStrictEqual(data, {
    version: "2.1.0",
    runs: [
      {
        properties: { run: sealed.run, snapshot: sealed.snapshot, coverage: sealed.coverage },
        results: [result],
      },
    ],
  });
}

function* replay(sealed: CheckReport) {
  const p = yield* Candidate;
  const [finding] = sealed.findings;
  assert(finding);
  yield* Effect.forEach(
    formats,
    Effect.fnUntraced(function* (format: Format) {
      const args = ["status", "--run", sealed.run, "--format", format];
      const { stdout } = yield* p.run(invocation(args, 1));
      if (format === "json") assert.deepEqual(yield* report(stdout), sealed);
      else if (format === "jsonl") assert.deepEqual(yield* events(stdout, false), sealed);
      else if (format === "text") assert(stdout.includes(finding.ask));
      else annotations(stdout, sealed, format);
    }),
    { concurrency: 4, discard: true },
  );
}

function liveReport(format: Format, stdout: string) {
  return format === "jsonl" ? events(stdout, true) : report(stdout);
}

function* live(sealed: CheckReport, preview: boolean) {
  const p = yield* Candidate;
  const [f] = sealed.findings;
  assert(f);
  for (const format of formats) {
    const args = preview ? ["check", "--all", "--reshape"] : ["check"];
    const call = invocation([...args, "--format", format], 1, preview ? "none" : "history");
    const { stdout } = yield* p.run(call);
    if (format === "jsonl" || format === "json") {
      const current = yield* liveReport(format, stdout);
      assert.equal(current.mode, preview ? "reshape" : "full");
      assert.equal(current.findings[0]?.clause, f.clause);
      if (!preview) assert.deepEqual(yield* saved(current.run, 1), current);
    } else if (format === "text") assert(stdout.includes("src/shared/"));
    else {
      assert(stdout.includes(f.clause));
      assert(decodeURIComponent(stdout).includes(f.fingerprint));
    }
  }
}

export function* formatsAndAnswers() {
  const p = yield* Candidate;
  yield* adopt();
  for (const mode of ["hypothetical", "guide"]) {
    if (mode === "guide") yield* p.write(mail, corrected);
    const args = ["status", mail, "--format"];
    const placement = yield* status((yield* p.run(invocation([...args, "json"]))).stdout);
    assert.equal(placement.mode, mode);
    assert.equal(placement.guide?.owner, "mailer");
    assert((yield* p.run(invocation([...args, "text"]))).stdout.includes(mail + " (" + mode + ")"));
  }
  const { sealed, finding } = yield* violate();
  yield* replay(sealed);
  const targets = [sealed.run, finding.ask, "universal@1", finding.clause];
  yield* Effect.forEach(
    targets,
    Effect.fnUntraced(function* (target: string) {
      const args = ["ask", target, question, "--format"];
      const text = (yield* p.run(invocation([...args, "text"]))).stdout;
      assert(text.includes(finding.ask) && text.includes(question));
      const result = yield* answer((yield* p.run(invocation([...args, "json"]))).stdout);
      assert.equal(result.original.snapshot, sealed.snapshot);
      assert.deepEqual(result.original.evidence, finding.evidence);
      assert.equal(result.question, question);
    }),
    { concurrency: 4, discard: true },
  );
  yield* p.run(invocation(["ask", "universal@1#file-ceiling", "--json"], 3));
  yield* live(sealed, false);
  const preview = yield* report(
    (yield* p.run(invocation(["check", "--all", "--reshape", "--json"], 1))).stdout,
  );
  assert.equal(preview.findings[0]?.clause, "universal@1#reshape-orphans");
  yield* live(preview, true);
}
