import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import manifest from "../package.json";
import schema from "../schemas/status.schema.json";
import { Effect, type Scope } from "effect";
import { fingerprint, makeJsonlTracerLayer, type SpanRecord } from "../src/kernel/index.ts";
import * as C from "../src/contracts/index.ts";
import { seal, type Sealed } from "../src/evidence/index.ts";
import { analyzers } from "../src/packs/index.ts";
import { status, validateStatus } from "../src/guide/index.ts";

const accepts = new Ajv2020({ strict: true }).compile(schema);
const root = resolve(import.meta.dir, "../../..");
const source = "workspaces/core/src";
const runtime = `${source}/kernel/runtime.ts`;
const dependencies = Object.keys(manifest.dependencies).sort();
const component: C.Standard = {
  id: "universal@1",
  digest: fingerprint("component"),
  rules: [
    { clause: "universal@1#scc", text: "Cycles", domain: "component", scope: "graph", tool: null },
  ],
};
const standard: C.Standard = {
  id: "typescript@1",
  digest: fingerprint("standard"),
  rules: [
    { clause: "typescript@1#types", text: "Types", domain: "file", scope: "file", tool: "tsc" },
  ],
};

const config = readFileSync(resolve(root, "tenet.toml"), "utf8");
const files = [runtime, "workspaces/core/package.json", ".contracts/engineering/CONTRACT.md"];
const input = (path: string) => ({ path, text: readFileSync(resolve(root, path), "utf8") });
function fixture(edits: C.Open["overlay"] = [], standards = [standard]) {
  const overlay = [...files.map(input), ...edits];
  if (!edits.some((e) => e.path === "tenet.toml"))
    overlay.push({ path: "tenet.toml", text: config });
  return C.openPreview({ root: resolve(root, ".contracts/product"), overlay }, standards);
}

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

const checked = Effect.fnUntraced(function* (p: C.Project, path: string | null, last?: Sealed) {
  const result = yield* status(p, path, last ?? null);
  expect(accepts(result)).toBe(true);
  expect(yield* validateStatus(result)).toEqual(result);
  expect(result.snapshot).toBe(p.head.snapshot.id);
  return result;
});

scenario("repository distinguishes an absent run, current gaps and a stale check", function* () {
  const project = yield* fixture([], [standard, component]);
  const bare = yield* checked(project, null);
  expect(bare.mode).toBe("repository");
  expect(bare.repository).toEqual({
    health: expect.objectContaining({ languages: expect.any(Array) }),
    packs: ["typescript@1", "universal@1"],
    contracts: project.head.policy.contracts.length,
    freshness: "unknown",
    last_run: null,
    next_action: expect.stringContaining("tenet check --mechanical"),
  });
  const inventory = yield* C.compile(project, [runtime], "mechanical");
  const last = yield* seal("R1", inventory, [], { total_ms: 1 }, "finished");
  const current = yield* checked(project, null, last);
  const requested = last.report.coverage.requested;
  expect(requested + (last.manifest.comparisons?.length ?? 0)).toBe(inventory.items.length);
  expect(last.report.coverage.excluded).toBe(7);
  expect(current.repository?.last_run).toEqual({
    run: "R1",
    snapshot: project.head.snapshot.id,
    complete: false,
    requested,
    unverified: requested,
    violated: 0,
  });
  const extra = { path: `${source}/guide/extra.ts`, text: "" };
  const changed = yield* fixture([extra], [standard, component]);

  const stale = yield* checked(changed, null, last);
  expect(stale.repository?.last_run).toEqual(current.repository?.last_run);
  expect(stale.snapshot).not.toBe(last.report.snapshot);
  expect(stale.repository?.next_action).toContain("tenet check");
});

scenario("kernel status includes dependencies, clauses and the local entry point", function* () {
  const docs = ["distribution", "product", "evidence"].map(
    (id) => ".contracts/" + id + "/CONTRACT.md",
  );
  docs.push("workspaces/core/.contracts/queries/CONTRACT.md", `${source}/kernel/index.ts`);
  const project = yield* fixture(docs.map(input), [standard, component]);
  const result = yield* checked(project, "./" + runtime);
  expect(result.mode).toBe("guide");
  expect(result.guide?.path).toBe(runtime);
  expect(result.guide?.owner).toBe("@tenet/core");
  expect(result.guide?.allowed_dependencies).toEqual(dependencies);
  const governing = ["core.queries", "distribution", "engineering", "evidence", "product"];
  const clauses = project.head.policy.contracts
    .filter((contract) => governing.includes(contract.id))
    .flatMap((contract) => contract.clauses.map((clause) => clause.id));
  expect(result.guide?.requirements).toEqual(
    [...clauses, "typescript@1#types", "universal@1#scc"].sort(),
  );
  expect(result.guide?.verification).toContain("tsc");
  expect(result.guide?.verification).toContain("core.queries#tracked-inputs");
  expect(result.guide?.edit_footprint).toEqual([
    ".contracts/distribution/CONTRACT.md",
    ".contracts/engineering/CONTRACT.md",
    ".contracts/evidence/CONTRACT.md",
    ".contracts/product/CONTRACT.md",
    "workspaces/core/.contracts/queries/CONTRACT.md",
    "workspaces/core/package.json",
    `${source}/kernel/index.ts`,
  ]);
});

for (const { file, valid, named } of [
  { file: "guide/new-helper.ts", valid: true, named: true },
  { file: "utils/foo.ts", valid: false, named: false },
  { file: "bogus/x.ts", valid: false, named: true },
  { file: "guide/unsafe_/extra.ts", valid: false, named: true },
]) {
  scenario(`virtual placement of ${file} leaves the tree intact`, function* () {
    const project = yield* fixture([], [standard, component]);
    const head = project.head;
    const id = head.snapshot.id;
    const path = `${source}/${file}`;
    const host = Bun.file(resolve(project.root, path));
    expect(yield* Effect.promise(() => host.exists())).toBe(false);
    const result = yield* checked(project, path);
    expect(result.mode).toBe("hypothetical");
    expect(result.guide?.placement_conforms).toBe(valid);
    expect(result.guide?.name_conforms).toBe(named);
    const targets = file.startsWith("guide/") ? ["contracts", "evidence", "graph"] : [];
    expect(result.guide?.allowed_dependencies).toEqual([...dependencies, ...targets].sort());
    expect(result.guide?.effects).toEqual([]);
    if (file.includes("unsafe_")) expect(result.guide?.hazards).toHaveLength(1);
    expect(project.head).toBe(head);
    expect(head.snapshot.id).toBe(id);
    expect((yield* head.runtime.run(head.snapshot.exists, path)).value).toBe(false);
    expect(yield* Effect.promise(() => host.exists())).toBe(false);
  });
}

scenario("declared exceptions keep their check command and observed effects", function* () {
  const path = `${source}/guide/unsafe/request.ts`;
  const settings = `${config}
[[hazard]]
id = "external-request"
path = "${path}"
rule = "typescript@1#types"
owner = "core"
entry = "${source}/guide/index.ts"
reason = "Read a remote resource"
removal = "When offline"
`;
  const p = yield* fixture([
    { path: "tenet.toml", text: settings },
    { path, text: 'export const result = fetch("https://example.invalid");' },
    {
      path: "workspaces/core/.contracts/sample/CONTRACT.md",
      text: sampleContract('checks:\n  shape:\n    command: ["bun", "test"]'),
    },
  ]);

  const { guide } = yield* checked(p, path);
  expect(guide?.hazards).toEqual(["external-request"]);
  expect(guide?.effects).toEqual(["network"]);
  expect(guide?.verification).toContain("bun test");
  expect(guide?.placement_conforms).toBe(true);
});

function sampleContract(metadata: string, governs = "src/guide/**") {
  return `---
id: sample
kind: package
owner: core
governs: ["${governs}"]
${metadata}
---
## Keep public exports. {#shape}
`;
}

function nominated(file: string, text: string) {
  const contract = sampleContract(`example: src/sample-guide/${file}`, "src/sample-guide/**");
  return fixture([
    { path: "workspaces/core/.contracts/sample/CONTRACT.md", text: contract },
    { path: `${source}/sample-guide/index.ts`, text: "export const entry = 1;" },
    { path: `${source}/sample-guide/${file}`, text },
  ]);
}

const evidence = Effect.fnUntraced(function* (p: C.Project, path: string, failed: boolean) {
  const inventory = yield* C.compile(p, [path], "mechanical");
  const obligation = inventory.items.find((item) => item.binding.kind === "native");
  if (!obligation) return yield* Effect.fail("Missing fixture check");
  const { id } = obligation;
  const stdout = failed ? `${path}(1,1): error TS2322: Invalid export` : "";
  const [observation] = yield* analyzers.decode(
    "tsc",
    { code: Number(failed), stdout, stderr: "" },
    [obligation],
  );
  if (!observation) return yield* Effect.fail("Missing fixture observation");
  const key = { name: "guide.fixture", version: 1, input: id };
  const root = { key, hash: fingerprint(observation) };
  const trace = { value: observation, root, deps: [], reused: false };
  const proof = { obligation, trace, verifier: "native:tsc" };
  return yield* seal(
    "R2",
    inventory,
    [{ id, proof, outcome: failed ? "violated" : "holds" }],
    { total_ms: 1 },
    "finished",
  );
});

for (const { file, exported, failed } of [
  { file: "sample.ts", exported: true, failed: false },
  { file: "type.ts", exported: true, failed: false },
  { file: "private.ts", exported: false, failed: false },
  { file: "unsafe/sample.ts", exported: true, failed: false },
  { file: "broken.ts", exported: true, failed: true },
]) {
  scenario(`nomination of ${file} requires verified, safe exports`, function* () {
    const path = `${source}/sample-guide/${file}`;
    const text = file === "type.ts" ? "type Sample = number;" : "const sample = 1;";
    const p = yield* nominated(file, exported ? "export " + text : text);

    const last = yield* evidence(p, path, failed);
    expect(last.report.coverage.violated).toBe(Number(failed));
    const result = yield* checked(p, `${source}/sample-guide/index.ts`, last);
    expect(result.guide?.example).toBe(file === "sample.ts" ? path : null);
    if (file === "sample.ts") {
      const unverified = yield* checked(p, `${source}/sample-guide/index.ts`);
      expect(unverified.guide?.example).toBeNull();
    }
  });
}

scenario("resolution gaps qualify both observed effects and potential callers", function* () {
  const path = `${source}/guide/gap.ts`;
  const p = yield* fixture([{ path, text: 'import "./absent.ts"; fetch("/");' }]);

  const { guide } = yield* checked(p, path);
  expect(guide?.effects).toContain("network");
  expect(guide?.verification.join("\n")).toMatch(/effects.*absent/u);
  expect(guide?.verification.join("\n")).toMatch(/edit footprint.*absent/u);
});

scenario("validator rejects the same malformed status documents as Draft 2020-12", function* () {
  const project = yield* fixture([], [standard, component]);
  const repo = yield* checked(project, null);
  const result = yield* checked(project, runtime);
  const { guide } = result;
  for (const invalid of [
    null,
    [],
    {},
    { ...repo, schema: "tenet.status/3" },
    { ...repo, extra: true },
    { ...repo, snapshot: "" },
    { ...repo, guide },
    { ...repo, mode: "guide" },
    { ...repo, repository: { ...repo.repository, contracts: -1 } },
    { ...repo, repository: { ...repo.repository, contracts: 1.5 } },
    { ...repo, repository: { ...repo.repository, last_run: { run: "R1" } } },
    { ...result, mode: "other" },
    { ...result, guide: { ...guide, extra: true } },
    { ...result, guide: { ...guide, effects: ["x", "x"] } },
    { ...result, guide: { ...guide, hazards: [""] } },
    { ...result, guide: { ...guide, owner: "" } },
    { ...result, guide: { ...guide, name_conforms: 1 } },
  ]) {
    expect(accepts(invalid)).toBe(false);
    expect((yield* Effect.flip(validateStatus(invalid)))._tag).toBe("GuideValidationError");
  }
});

scenario("status spans distinguish successful summaries from failed path reads", function* () {
  const project = yield* fixture();
  const spans: SpanRecord[] = [];
  const tracer = makeJsonlTracerLayer((span) => spans.push(span));
  yield* status(project, null, null).pipe(Effect.provide(tracer));
  const error = yield* status(project, "../outside", null).pipe(
    Effect.provide(tracer),
    Effect.flip,
  );
  expect(error._tag).toBe("GuideReadError");
  const calls = spans.filter((span) => span.name === "tenet.guide.status");
  expect(calls.map((span) => span.status)).toEqual(["ok", "error"]);
  expect(calls[1]?.errorTag).toBe(error._tag);
});
