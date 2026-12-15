import { Effect, Schema } from "effect";
import { afterEach, beforeEach, expect, test, mock, spyOn } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import askSchema from "../schemas/ask.schema.json";
import checkSchema from "../schemas/check.schema.json";
import { exitCode, main, render, type Exit } from "../src/cli/index.ts";
import * as C from "../src/contracts/index.ts";
import { execute } from "../src/mechanical/index.ts";
import { analyzers } from "../src/packs/index.ts";
import * as sandbox from "../src/sandbox/index.ts";
import * as E from "../src/evidence/index.ts";
import * as K from "../src/kernel/index.ts";
import { openHistory } from "../src/storage/index.ts";

const ajv = new Ajv2020({ strict: true });
const validCheck = ajv.compile<E.CheckReport>(checkSchema);
const validAsk = ajv.compile(askSchema);
const cycle = "universal@1#acyclic-components";
const config = 'version = 1\n[pack]\nuse = ["universal@1"]\n[policy]\nprofile = "strict"\n';
let root: string;

function git(...args: string[]) {
  const result = Bun.spawnSync(["git", ...args], { cwd: root });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
}

beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), "tenet-comparison-"));
  git("init", "--quiet", "--template=");
  fs.writeFileSync(join(root, "a.ts"), "import './b';\n");
  fs.writeFileSync(join(root, "b.ts"), "import './a';\n");
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function commitCycle(withPolicy = true) {
  if (withPolicy) fs.writeFileSync(join(root, "tenet.toml"), config);
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.org", "commit", "-qm", "cycle");
}

async function check(expected: Exit) {
  let out = "";
  let err = "";
  const code = await Effect.runPromise(
    main(["check", "--base", "HEAD", "--mechanical", "--json"], version, {
      cwd: () => root,
      out: (line) => (out += line),
      err: (line) => (err += line),
    }),
  );
  expect(code, err || out).toBe(expected);
  const report: unknown = JSON.parse(out);
  if (!validCheck(report)) throw new Error(JSON.stringify(validCheck.errors));
  const history = await Effect.runPromise(openHistory(root));
  const sealed = await Effect.runPromise(history.read(report.run));
  if (!sealed) throw new Error("Missing published run");
  expect(sealed.report).toEqual(report);
  return sealed;
}

test("OTLP is opt-in and exports the local run trace with logs and metrics", async () => {
  commitCycle();
  fs.writeFileSync(join(root, "b.ts"), "export const b = 1;\n");
  const key = "OTEL_EXPORTER_OTLP_ENDPOINT";
  const previous = process.env[key];
  const sent = new Map<string, string>();
  const client: { fetch: (...args: Parameters<typeof fetch>) => Promise<Response> } = globalThis;
  const network = spyOn(client, "fetch").mockImplementation(async (url, init) => {
    sent.set(new URL(String(url)).pathname, await new Response(init?.body).text());
    return Response.json({});
  });
  try {
    delete process.env[key];
    await check(0);
    expect(network).not.toHaveBeenCalled();
    process.env[key] = "http://collector.invalid";
    const { report } = await check(0);
    const file = join(root, ".tenet", "runs", report.run, "traces.jsonl");
    const line = fs.readFileSync(file, "utf8").trim().split("\n").at(-1);
    const span = Schema.decodeSync(Schema.fromJsonString(K.SpanRecord))(line ?? "");
    expect(sent.get("/v1/traces")).toContain(span.traceId);
    expect(sent.get("/v1/traces")).toContain(span.spanId);
    expect(sent.get("/v1/logs")).toContain("Command finished");
    expect(sent.get("/v1/metrics")).toContain("tenet.cli.commands");
  } finally {
    network.mockRestore();
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});

function comparison({ manifest, objects }: E.Sealed) {
  const row = manifest.comparisons?.find((r) => r.clause === cycle);
  if (row?.outcome !== "violated") throw new Error("Missing comparison violation");
  const [key] = row.evidence;
  if (!K.isDigest(key)) throw new Error("Missing proof digest");
  const proof = objects.get(key);
  if (!proof) throw new Error("Missing proof");
  expect(K.fingerprint(proof)).toBe(key);
  expect(proof).toMatchObject({
    snapshot: manifest.inventory.baseSnapshot,
    obligation: { id: row.id, clause: cycle },
    trace: { value: { support: { members: ["a.ts", "b.ts"] } } },
  });
  return { row, key, proof };
}

for (const cell of ["base/base", "head/base"]) {
  test(`a fixed two-file cycle retains the ${cell} proof without blocking head`, async () => {
    commitCycle(cell === "base/base");
    fs.writeFileSync(join(root, "tenet.toml"), config);
    fs.writeFileSync(join(root, "b.ts"), "export const b = 1;\n");
    const sealed = await check(0);
    const { report, manifest, bytes, objects } = sealed;
    const { row, key, proof } = comparison(sealed);
    expect(proof).toMatchObject({ obligation: { cell } });
    expect(report.snapshot).not.toBe(manifest.inventory.baseSnapshot);
    expect(report.obligations.length).toBeGreaterThan(0);
    for (const result of report.obligations) {
      expect(result.outcome).toBe("holds");
      expect(manifest.inventory.items.find((item) => item.id === result.id)?.cell).toBe(
        "head/head",
      );
    }
    expect(report.coverage.violated).toBe(0);
    expect(report.complete).toBe(true);
    expect(report.findings).toEqual([]);
    expect(exitCode(sealed)).toBe(0);
    const annotations = render(sealed, "github");
    expect(annotations).toContain("::notice title=tenet standalone::a.ts");
    expect(annotations).not.toMatch(/::(?:warning|error)|tenet ask/u);
    const log: unknown = JSON.parse(render(sealed, "sarif"));
    expect(log).toMatchObject({ runs: [{ results: [], invocations: [{ exitCode: 0 }] }] });
    const corrupt = (id: K.Digest) => Effect.succeed(id === key ? {} : objects.get(id));
    await expect(Effect.runPromise(E.restore(bytes, manifest, corrupt))).rejects.toThrow(/hash/i);
    for (const comparisons of [[], [row, row]]) {
      const meta = { ...manifest, comparisons };
      expect(() => Effect.runSync(E.validateReport(report, meta))).toThrow();
    }
  });
}

test("removing policy cannot hide a cycle on head code", async () => {
  commitCycle();
  fs.unlinkSync(join(root, "tenet.toml"));
  const sealed = await check(1);
  const { report, manifest } = sealed;
  expect(report.findings.map((f) => f.clause).sort()).toEqual([
    cycle,
    "universal@1#policy-authority",
  ]);
  const context = Effect.runSync(
    E.resolveAskTarget(
      sealed,
      Effect.runSync(E.parseAskTarget(report.findings.find((f) => f.clause === cycle)?.ask ?? "")),
    ),
  );
  expect(context.proofs[0]?.obligation.cell).toBe("base/head");
  const answer = Effect.runSync(E.deterministicAnswer(context, null)).report;
  expect(validAsk(answer)).toBe(true);
  expect(answer?.original.snapshot).toBe(report.snapshot);
  expect(answer?.original.snapshot).not.toBe(manifest.inventory.baseSnapshot);
  const comparisons = [...(manifest.comparisons ?? []), ...report.obligations];
  const coverage = {
    ...report.coverage,
    applicable: 0,
    requested: 0,
    violated: 0,
    holds: 0,
    reused: 0,
  };
  const hidden = { ...report, coverage, obligations: [], findings: [] };
  expect(() =>
    Effect.runSync(E.validateReport(hidden, { ...manifest, links: {}, comparisons })),
  ).toThrow();
});

test("a pre-separation finding cites its base proof while the session stays bound to head", async () => {
  commitCycle();
  fs.unlinkSync(join(root, "tenet.toml"));
  const { manifest, report, objects } = await check(1);
  const item = manifest.inventory.items.find((i) => i.cell === "base/base" && i.clause === cycle);
  const row = manifest.comparisons?.find((r) => r.id === item?.id);
  const finding = report.findings.find((f) => f.clause === cycle);
  if (!item || !finding || row?.outcome !== "violated") throw new Error("Missing cycle");
  const inventory = { ...manifest.inventory, items: [item] };
  const links = { F1: item.id };
  const passed = { holds: 0, unverified: 0, reused: 0, excluded: 0 };
  const coverage = { ...passed, applicable: 1, requested: 1, violated: 1 };
  const { run, mode, snapshot, scope } = report;
  const header = { schema: "tenet.check/1", run, mode, snapshot, scope };
  const bytes = JSON.stringify({
    ...header,
    complete: true,
    cost_usd: 0,
    timing: { total_ms: 1 },
    coverage,
    obligations: [row],
    findings: [{ ...finding, id: "F1", ask: report.run + "/F1", evidence: row.evidence }],
  });
  const end = manifest.end;
  const digest = K.fingerprint({ bytes, inventory, links, end, objects: row.evidence });
  const legacy = await Effect.runPromise(
    E.restore(bytes, { inventory, links, end, digest }, (k) => Effect.succeed(objects.get(k))),
  );
  const context = Effect.runSync(
    E.resolveAskTarget(legacy, Effect.runSync(E.parseAskTarget(report.run + "/F1"))),
  );
  const answer = Effect.runSync(E.deterministicAnswer(context, null)).report;
  expect(validAsk(answer)).toBe(true);
  expect(answer?.original.snapshot).toBe(inventory.baseSnapshot);
  expect(answer?.answer).toContain(inventory.baseSnapshot);
  expect(report.snapshot).toBe(context.runSnapshot);
  expect(context.runSnapshot).not.toBe(answer?.original.snapshot);
});

function checkerFixture() {
  const dir = join(root, ".contracts/api");
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(join(root, "scripts"));
  fs.writeFileSync(
    join(dir, "CONTRACT.md"),
    `---
id: api
kind: function
owner: team
governs: ["a.ts"]
checks: {check: [bun, scripts/check.ts]}
---
## Check {#check}`,
  );
  fs.writeFileSync(join(root, "scripts/check.ts"), 'import "./helper";');
  fs.writeFileSync(join(root, "scripts/helper.ts"), 'import "./version";');
  const helper = join(root, "scripts/version.ts");
  fs.writeFileSync(helper, 'export const version="base"');
  commitCycle(false);
  return helper;
}

function inspect(prepare: typeof sandbox.prepare, headOnly = false) {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const project = yield* C.openProject({ root, base: "HEAD", cache: null, overlay: [] }, []);
        const plan = yield* C.compile(project, "all", "mechanical");
        const items = headOnly
          ? plan.items.filter((o) => o.cell.startsWith("head/") && o.binding.kind === "declared")
          : plan.items;
        const limits = { ms: 1000, bytes: 1024, memory: 1e8, processes: 4, scratch: 1024 };
        const job = {
          project,
          inventory: { ...plan, items },
          analyzers,
          limits,
          emit: () => Effect.void,
        };
        return yield* execute(job).pipe(Effect.provideService(sandbox.SandboxService, { prepare }));
      }),
    ),
  );
}

test("each code snapshot sees the complete checker from the policy side", async () => {
  fs.writeFileSync(checkerFixture(), 'export const version="head"');
  const inputs: string[] = [];
  const { results } = await inspect((snapshot, command) =>
    Effect.gen(function* () {
      const mounted = command.files.find((f) => f.path === "scripts/version.ts");
      if (!mounted) return yield* new sandbox.SandboxInvalidError({ message: "Missing helper" });
      const bytes = yield* snapshot.bytes(mounted.entry.hash).pipe(Effect.orDie);
      inputs.push(new TextDecoder().decode(bytes));
      const result: sandbox.Result = {
        end: "exit",
        code: 0,
        stdout: '{"ok":true}',
        stderr: "",
        truncated: false,
      };
      return { identity: snapshot.id.slice(3), run: () => Effect.succeed(result) };
    }),
  );
  expect(results.filter((r) => r.outcome === "holds")).toHaveLength(4);
  expect(inputs.map((s) => s.split('"')[1]).sort()).toEqual(["base", "base", "head", "head"]);
});

test("a missing policy import cannot be filled from the other code snapshot", async () => {
  fs.unlinkSync(checkerFixture());
  const spy = mock(() =>
    Effect.fail(new sandbox.SandboxInvalidError({ message: "unexpected execution" })),
  );
  const { results } = await inspect(spy, true);
  expect(results.map((r) => r.outcome)).toEqual(["unverified", "unverified"]);
  expect(spy).not.toHaveBeenCalled();
});
