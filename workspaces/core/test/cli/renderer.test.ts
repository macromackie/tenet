import { test, expect } from "bun:test";
import { Effect, Fiber } from "effect";
import { github } from "../../src/cli/render/github.ts";
import { report } from "../../src/cli/render/report.ts";
import { exampleRule } from "../../src/contracts/index.ts";
import { type ChecklistDoc } from "../../src/check/index.ts";
import { delta } from "../../src/check/history/invalidation.ts";
import { renderer, discover } from "../../src/cli/progress.ts";
import { clean, fit, frame, elapsed } from "../../src/cli/renderer.ts";
import { direct, check, options, fixture, script } from "../review/harness.ts";
import { parallel } from "../review/challenge.ts";
function terminal() {
  const chunks: string[] = [];
  const state = { width: 92, time: 0 };
  const io = {
    cwd: () => ".",
    tty: true,
    err: (s: string) => {
      chunks.push(s);
    },
    out: () => {},
    columns: () => state.width,
    now: () => state.time,
  };
  return { chunks, state, io };
}
test.concurrent("committed snapshots coalesce, drop stale versions and keep confirmed defects through close", async () => {
  using repo = fixture();
  const docs: ChecklistDoc[] = [];
  const { io, state, chunks } = terminal();
  const r = renderer(io, {});
  r.begin();
  expect(chunks.join("")).toContain("Tenet · discovering…");
  expect((await check(repo.root, script(parallel).stream, options, docs)).exit).toBe(1);
  const active = docs.find((d) => d.batches.some((b) => b.status === "assigned"));
  const failed = docs.find((d) => d.findings.length);
  const end = docs.at(-1);
  if (!active || !failed || !end) throw Error("missing committed snapshots");
  const start = chunks.length;
  state.time = 99;
  r.emit(active);
  r.tick();
  expect(chunks.length).toBe(start);
  state.time = 100;
  r.tick();
  expect(chunks.at(-1)).toContain("W1");
  expect(chunks.at(-1)).toContain("checking");
  for (const d of [failed, active]) r.emit(d);
  expect(chunks.length).toBe(start + 1);
  state.time = 200;
  state.width = 24;
  r.tick();
  const shown = Bun.stripANSI(chunks.at(-1) ?? "");
  expect(shown).toContain("FAIL");
  for (const s of shown.split("\n")) expect(Bun.stringWidth(s)).toBeLessThanOrEqual(24);
  r.emit(end);
  r.close();
  r.close();
  expect(chunks.at(-2)).toContain("R1/F1");
  expect(chunks.at(-1)).toBe("\x1b[?7h\x1b[?25h\n");
  expect(frame(end, 23800, 120, 10)).toContain("1 failed");
  expect(elapsed(23800)).toBe("00:23.8");
  plainOutput(docs);
});
function plainOutput(docs: ChecklistDoc[]) {
  for (const [tty, env] of [
    [false, {}],
    [true, { TERM: "dumb" }],
    [true, { NO_COLOR: "" }],
  ] as const) {
    const t = terminal();
    const plain = renderer({ ...t.io, tty }, env);
    plain.begin();
    docs.forEach(plain.emit);
    plain.close();
    const log = t.chunks.join("");
    expect(log).not.toContain("\r");
    expect(log).not.toContain("\x1b");
    expect(log.match(/FAIL/gu)).toHaveLength(1);
    expect(log).toContain("settled");
    expect(log.match(/W1 started/gu)).toHaveLength(1);
    expect(log.match(/B1 completed/gu)).toHaveLength(1);
  }
}
test("display cell clipping and workflow commands are safe", () => {
  expect(clean("\x1b[2J::error\r\n##[warning]")).not.toMatch(/::|##\[|\p{Cc}/u);
  expect(fit("a界界", 4)).toBe("a界…");
});
test.concurrent("scoped interruption restores an interactive terminal", async () => {
  const t = terminal();
  await Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkScoped(
        Effect.scoped(discover(t.io, {}).pipe(Effect.andThen(Effect.never))),
      );
      yield* Effect.yieldNow;
      yield* Fiber.interrupt(fiber);
    }).pipe(Effect.scoped),
  );
  expect(t.chunks.join("")).toContain("discovering");
  expect(t.chunks.join("")).toContain("\x1b[?25l");
  expect(t.chunks.at(-1)).toContain("\x1b[?25h");
});

test.concurrent("reopen summaries retain the probe reason without printing internal keys", async () => {
  using repo = fixture();
  const r = await check(repo.root);
  const key = r.plan + "/predicate";
  const why = delta([{ kind: "probe", key, value: r.head }], []);
  const output = report({
    result: { ...r, previous: "R1", rows: r.rows.map((row) => ({ ...row, why })) },
  });
  expect(output).toContain("probe removed");
  expect(output).not.toMatch(/b3:[a-f0-9]{64}/u);
  expect(why[0]?.key).toBe(key);
});

test.concurrent("reopening explains paired snapshot and probe changes and prefers a specific affected path", async () => {
  using repo = fixture();
  const r = await check(repo.root);
  const probe = { kind: "probe", key: r.plan + "/predicate", value: r.plan };
  const snapshot = { kind: "relation", key: "head/snapshot", value: r.plan };
  const why = delta(
    [probe, snapshot],
    [
      { ...probe, key: r.head + "/predicate" },
      { ...snapshot, value: r.head },
    ],
  );
  function render() {
    return report({
      result: { ...r, previous: "R1", rows: r.rows.map((row) => ({ ...row, why })) },
    });
  }
  expect(render()).toContain("Reopened because the checked snapshot and probe inputs changed.");
  expect(render()).not.toContain("/predicate");
  why.push(
    ...delta([], [{ kind: "file", key: "head/ordinary/src/\x1b[2Jmail.ts", value: r.head }]),
  );
  expect(render()).toContain("mail.ts added");
  expect(render()).not.toContain("\x1b");
  expect(render()).not.toMatch(/head\/ordinary|probe inputs/u);
  expect(why.some((w) => w.key === probe.key)).toBeTrue();
});

test.concurrent("probe summaries count distinct claims, bound examples and retain separate causes", async () => {
  using repo = fixture("\n## Second {#two}\nKeep records.");
  const r = await check(repo.root, script(direct).stream, {
    ...options,
    limits: { ...options.limits, maxTokens: 0 },
  });
  const gaps = r.claims.flatMap(({ id: claim }) =>
    ["one.ts", "two.ts", "three.ts", "four.ts"].map((file) => ({
      code: "probe",
      claim,
      reason: file + ":1:1 dynamic member " + "x".repeat(1000),
      retry: "Retry.",
      probe: { adapter: exampleRule, receipt: r.plan },
    })),
  );
  const extra = r.claims.map(({ id: claim }) => ({
    code: "probe",
    claim,
    reason: "Missing compiler",
    retry: "Install it.",
  }));
  const output = report({ result: { ...r, gaps: [...gaps, ...extra] } });
  expect(output.match(/^GAP .*2 claims/gmu)).toHaveLength(2);
  expect(output).toContain("one.ts");
  expect(output).not.toContain("four.ts");
  expect(output).not.toContain("x".repeat(201));
  expect(output.match(/Missing compiler/gu)).toHaveLength(1);
});

test.concurrent("only confirmed regressions annotate the first added line within a range", async () => {
  using repo = fixture();
  const r = await check(repo.root, script(parallel).stream, options, []);
  const [first] = r.findings;
  if (!first?.location || !first.comparison) throw Error("Missing confirmed finding");
  const span = { ...first, location: { ...first.location, endLine: 5 }, addedLine: 4 };
  const { addedLine, ...off } = span;
  const existing = {
    ...span,
    status: "existing" as const,
    blocking: false,
    observed: "inherited detail",
  };
  const unknown = { ...span, status: "unknown" as const, observed: "no evidence" };
  const result = {
    ...r,
    scope: "changed" as const,
    findings: [span, off, existing, existing, unknown],
  };
  const { annotations, summary } = github(result);
  expect(annotations.trim().split("\n")).toHaveLength(1);
  expect(annotations).toContain(",line=" + addedLine + ",title=");
  expect(summary).toContain("Off-diff regressions");
  expect(summary).toStartWith("### Tenet " + r.run + "\n");
  const audit = github({
    ...r,
    scope: "all",
    findings: [
      { ...existing, blocking: true },
      { ...existing, blocking: true },
    ],
  });
  expect(audit.annotations).toBe("");
  expect(audit.summary).toContain("2 inherited findings");
  expect(audit.summary).not.toContain("inherited detail");
  for (const text of [summary, report({ result })]) {
    expect(text.match(/2 inherited/gu)).toHaveLength(1);
    expect(text).not.toContain("inherited detail");
  }
  for (const f of [
    { ...span, confirmedBy: [] },
    { ...span, addedLine: 6 },
    { ...span, blocking: false },
  ])
    expect(github({ ...r, findings: [f] }).annotations).toBe("");
});
