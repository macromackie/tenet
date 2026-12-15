import { expect, mock, test } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import { resolve } from "node:path";
import * as C from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import { execute, type Job } from "../src/mechanical/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";
import * as sandbox from "../src/sandbox/index.ts";

const root = resolve(import.meta.dir, "../../../.contracts/product");
type Scenario = Generator<Effect.Effect<unknown, unknown, Scope.Scope>, void, never>;
function scopedTest(name: string, body: () => Scenario) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(body))));
}

const config = 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"';
const hazard = "universal@1#hazard-containment";
const example = "universal@1#canonical-examples";
const check = "api#use";
const target = "pkg/src/api.ts";
const checker = "pkg/check.ts";
const declaration = "pkg/.contracts/api/CONTRACT.md";
const contract = `---
id: api
owner: core
kind: function
example: src/api.ts
governs: ["src/**"]
checks: {use: [bun, ./check.ts]}
---
## Use {#use}`;

function open(files: Record<string, string>) {
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  return C.openProject({ root, base: null, cache: null, overlay }, standards);
}

function* job(project: C.Project, keep: (item: C.Obligation) => boolean) {
  const inventory = yield* C.compile(project, "all", "mechanical");
  const items = inventory.items.filter(keep);
  return {
    project,
    inventory: { ...inventory, items },
    limits: { ms: 3000, bytes: 4096, memory: 512 * 1024 ** 2, processes: 32, scratch: 1024 ** 2 },
    analyzers,
    emit: () => Effect.void,
  };
}

function* run(request: Job, prepare: typeof sandbox.prepare) {
  const layer = Layer.succeed(sandbox.SandboxService, { prepare });
  const { results, end, error } = yield* execute(request).pipe(Effect.provide(layer));
  expect(error).toBeNull();
  const sealed = yield* E.seal("R1", request.inventory, results, { total_ms: 1 }, end);
  return yield* E.restore(sealed.bytes, sealed.manifest, (key) =>
    Effect.succeed(sealed.objects.get(key)),
  );
}

const defect: C.Defect = {
  path: target,
  line: 1,
  column: 1,
  code: "E1",
  anchor: "call",
  severity: "error",
  message: "Bad return",
  observed: "A failed operation returned a value",
  expected: "Throw an error",
  consequence: "Callers cannot detect failure",
  guidance: "Propagate the error",
};
const success = '{"ok":true}';
const failure = JSON.stringify({ ok: false, defects: [defect] });

function prepared(stdout: string | null, onRun: () => void = () => {}) {
  if (stdout === null)
    return Effect.fail(new sandbox.SandboxUnavailableError({ message: "Tool unavailable" }));
  return Effect.succeed<sandbox.Prepared>({
    identity: "a".repeat(64),
    run: () =>
      Effect.sync(() => {
        onRun();
        const code = stdout === success ? 0 : 1;
        return { end: "exit", code, stdout, stderr: "", truncated: false };
      }),
  });
}

const files = {
  "tenet.toml": config,
  [declaration]: contract,
  [target]: "export function api() { return 1 }",
  [checker]: "console.log('head')",
};

for (const [stdout, outcome] of [
  [failure, "violated"],
  [null, "unverified"],
  [success, "holds"],
] as const) {
  scopedTest(
    `canonical examples inherit the declared prerequisite outcome of ${outcome}`,
    function* () {
      const project = yield* open(files);
      const request = yield* job(
        project,
        (o) => o.cell === "head/head" && [example, check].includes(o.clause),
      );
      const events: string[] = [];
      const onAssessment = (result: E.ObligationAssessment) =>
        Effect.sync(() => void events.push(result.id));
      const sealed = yield* run({ ...request, onAssessment }, () => prepared(stdout));
      const rows = sealed.report.obligations;
      const canonical = rows.find((row) => row.clause === example);
      expect(canonical?.outcome).toBe(outcome);
      const prerequisite = rows.find((r) => r.clause === check);
      if (!canonical || !prerequisite) throw new Error("Missing example or declared check");
      expect(events).toEqual([prerequisite.id, canonical.id]);
    },
  );
}

const hazards = {
  "tenet.toml":
    config +
    `
[[hazard]]
id = "raw"
path = "unsafe/raw.ts"
entry = "${target}"
rule = "eval"
owner = "core"
reason = "Legacy"
removal = "Replace"
[hazard.tests]
containment = ["check-containment"]
failure = ["check-failure"]`,
  "unsafe/raw.ts": "// ⚠ HAZARD\nexport function raw(code: string) { return eval(code) }",
  [target]: 'import { raw } from "../../unsafe/raw"; export function api() { return raw("1") }',
};

for (const [scenario, first, second, expected] of [
  ["both pass", success, success, "holds"],
  ["failure behavior is broken", success, failure, "violated"],
  ["containment fails and failure testing is unavailable", failure, null, "violated"],
  ["containment is unavailable", null, success, "unverified"],
  ["failure output is malformed", success, '{"ok":false,"defects":[]}', "unverified"],
] as const) {
  scopedTest(`hazard containment is ${expected} when ${scenario}`, function* () {
    const request = yield* job(
      yield* open(hazards),
      (o) => o.cell === "head/head" && o.clause === hazard,
    );
    const ran: string[] = [];
    const { report } = yield* run(request, (...[, command]) => {
      const tool = command.argv[0];
      return prepared(tool === "check-containment" ? first : second, () => ran.push(tool));
    });
    expect(report.obligations).toMatchObject([{ clause: hazard, outcome: expected }]);
    const commands = [];
    if (first) commands.push("check-containment");
    if (second) commands.push("check-failure");
    expect(ran).toEqual(commands);
    if (expected === "violated") expect(report.findings[0]?.observed).toBe(defect.observed);
    if (second === null) expect(report.complete).toBe(false);
  });
}

type Snapshot = C.View["snapshot"];
function* mounted(view: Snapshot, command: sandbox.Command, path: string) {
  const file = command.files.find((entry) => entry.path === path);
  if (!file) throw new Error("Missing mount " + path);
  const entry = yield* view.file.evaluate({ get: () => Effect.die("Unexpected read") }, path);
  if (entry?.hash !== file.entry.hash) throw new Error("Mount mismatch " + path);
  return new TextDecoder().decode(yield* view.bytes(entry.hash));
}

scopedTest(
  "cross-revision checks take the script from policy and assessed bytes from code",
  function* () {
    const before = {
      ...files,
      [checker]: "console.log('base')",
      [target]: "export function api() { return 0 }",
    };
    const base = (yield* open(before)).head;
    const project = yield* open(files);
    const request = yield* job(
      { ...project, base },
      (o) => o.clause === check && ["base/head", "head/base"].includes(o.cell),
    );
    const inputs: string[][] = [];
    const prepare = Effect.fnUntraced(function* (view: Snapshot, command: sandbox.Command) {
      const script = yield* mounted(view, command, checker);
      const subject = yield* mounted(view, command, target);
      return yield* prepared(success, () => inputs.push([script, subject]));
    });
    const sealed = yield* run(request, (view, command) =>
      prepare(view, command).pipe(Effect.orDie),
    );
    expect(inputs).toEqual([
      [before[checker], files[target]],
      [files[checker], before[target]],
    ]);
    const context = yield* E.resolveAskTarget(sealed, yield* E.parseAskTarget("R1"));
    const proof = context.proofs[0];
    expect(proof?.trace.root.key.input).toMatchObject({
      command: {
        key: {
          input: {
            invocation: { checker: { side: "base", snapshot: base.snapshot.id, path: checker } },
          },
        },
      },
    });
  },
);

scopedTest("a missing policy checker cannot silently run the head script", function* () {
  const base = (yield* open({ [declaration]: contract, [target]: files[target] })).head;
  const project = yield* open(files);
  const request = yield* job(
    { ...project, base },
    (o) => o.clause === check && o.cell === "base/head",
  );
  const prepare = mock(() => prepared(success));
  expect((yield* run(request, prepare)).report.obligations[0]?.outcome).toBe("unverified");
  expect(prepare).not.toHaveBeenCalled();
});

scopedTest(
  "a symbol failure blocks the example even when a native prerequisite is unavailable",
  function* () {
    const project = yield* open({
      ...files,
      "pkg/package.json": "{}",
      "tenet.toml": config.replace('"universal@1"', '"universal@1", "typescript@1"'),
      [target]: "export function api() {\n" + "  // line\n".repeat(55) + "}",
    });
    const selected = [example, "universal@1#function-ceiling", "typescript@1#tsc"];
    const request = yield* job(
      project,
      (o) => o.cell === "head/head" && selected.includes(o.clause),
    );
    const { report } = yield* run(request, () =>
      Effect.fail(new sandbox.SandboxUnavailableError({ message: "No compiler" })),
    );
    const row = report.obligations.find((r) => r.clause === example);
    expect(row).toMatchObject({
      outcome: "violated",
      reason: expect.stringContaining("No compiler"),
    });
  },
);
