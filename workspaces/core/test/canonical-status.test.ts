import { afterAll, beforeAll, expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import schema from "../schemas/status.schema.json";
import { compile, openProject, type Project } from "../src/contracts/index.ts";
import { seal, type Sealed } from "../src/evidence/index.ts";
import { execute, SandboxLive } from "../src/mechanical/index.ts";
import { standards, analyzers } from "../src/packs/index.ts";
import { status } from "../src/guide/index.ts";

type Scenario = Generator<Effect.Effect<unknown, unknown, Scope.Scope>, void, never>;
function check(name: string, body: () => Scenario) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(body))));
}

const accepts = new Ajv2020({ strict: true }).compile(schema);
const example = "src/decode.ts";
const existing = "src/read.ts";
const implementation = "export function decode(text: string) { return text.trim(); }";
const contract = `---
id: codec
kind: package
owner: codec
governs: ["src/**"]
example: { path: src/decode.ts, export: decode, shape: function }
checks:
  decode: ["bun", "test"]
---

## Decode text {#decode}

Decode input through the public entry point.
`;

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "tenet-canonical-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

function checkout(text: string, extra: Record<string, string> = {}) {
  const overlay = Object.entries({
    "package.json": '{"name":"codec"}',
    ".contracts/codec/CONTRACT.md": contract,
    [example]: text,
    [existing]: "export const read = true;",
    ...extra,
  }).map(([path, text]) => ({ path, text }));
  return openProject({ root, base: null, overlay, cache: null }, standards);
}

function* passing(project: Project) {
  const inventory = yield* compile(project, [example], "mechanical");
  const [obligation] = inventory.items;
  if (obligation?.binding.kind !== "declared") throw new Error("Missing decoder check");
  const { id, clause, subject } = obligation;
  const observation = { id, support: { subject }, failures: [], gap: null };
  const trace = yield* project.head.runtime.run(
    {
      name: "codec.check",
      version: 1,
      kind: "derived",
      input: () => Effect.succeed(id),
      output: () => Effect.succeed(observation),
      evaluate: () => Effect.succeed(observation),
    },
    id,
  );
  const proof = { obligation, trace, verifier: "declared:" + clause };
  const last = yield* seal(
    "R1",
    inventory,
    [{ id, proof, outcome: "holds" }],
    { total_ms: 1 },
    "finished",
  );
  expect(last.report.complete).toBe(true);
  return last;
}

function* recommendation(project: Project, last: Sealed | null, expected: string | null) {
  for (const path of [existing, "src/new.ts"]) {
    const result = yield* status(project, path, last);
    expect(accepts(result)).toBe(true);
    expect(result.mode).toBe(path === existing ? "guide" : "hypothetical");
    expect(result.snapshot).toBe(project.head.snapshot.id);
    expect(result.guide?.example).toBe(expected);
  }
}

check(
  "both placements require current, complete mechanical evidence for the nominated function",
  function* () {
    const project = yield* checkout(implementation);
    const last = yield* passing(project);
    yield* recommendation(project, last, example);
    yield* recommendation(project, null, null);
    const incomplete = yield* seal("R2", last.manifest.inventory, [], { total_ms: 1 }, "finished");
    yield* recommendation(project, incomplete, null);

    const changed = yield* checkout(implementation + "\n");
    expect(changed.head.snapshot.id).not.toBe(last.report.snapshot);
    yield* recommendation(changed, last, null);
  },
);

const invalid = {
  "another export": "export function encode() {}",
  "the wrong shape": "export const decode = 1;",
  "a type alias": "export type decode = string;",
  "a type-only export": "function decode() {} export type { decode };",
  "a renamed export": "function decode() {} export { decode as encode };",
  "an erased implementation": "declare function decode(): void; export { decode };",
  "a raw operation": implementation + ' eval("1");',
  "an unresolved operation": implementation + " obj[key]();",
};

for (const [reason, source] of Object.entries(invalid)) {
  check(`passing evidence cannot qualify a candidate with ${reason}`, function* () {
    const project = yield* checkout(source);
    yield* recommendation(project, yield* passing(project), null);
  });
}

check("a nominated public name resolves to its local implementation", function* () {
  const project = yield* checkout("function real() {} export {real as decode};");
  yield* recommendation(project, yield* passing(project), example);
});

const config = 'version = 1\n[pack]\nuse = ["universal@1"]\n[policy]\nprofile = "strict"';
function* customRule(rule: string, source: string, expected: string | null) {
  const project = yield* checkout(source, {
    "tenet.toml":
      config.replace('"universal@1"', "") +
      `
[[hazard]]
id="sink"
path="src/unsafe/raw.ts"
rule="${rule}"
entry="src/read.ts"
owner="codec"
reason="output"
removal="migration"`,
    "src/unsafe/raw.ts": "export function raw() { vendor.write(); }",
  });
  yield* recommendation(project, yield* passing(project), expected);
}

check("custom rules distinguish imported operations from matching method names", function* () {
  const local = "export function decode() { vendor.write(); }";
  yield* customRule("vendor.write", local, null);
  yield* customRule("vendor#write", local, example);
  yield* customRule(
    "vendor#write",
    'import {write as sink} from "vendor"; export function decode() { sink(); }',
    null,
  );
});

function* scanned(project: Project, scope: "all" | [string]) {
  const inventory = yield* compile(project, scope, "mechanical");
  const { results, end } = yield* execute({
    project,
    inventory,
    analyzers,
    emit: () => Effect.void,
    limits: { ms: 5000, bytes: 100000, memory: 100000, processes: 1, scratch: 10000 },
  }).pipe(Effect.provide(SandboxLive));
  return yield* seal("R3", inventory, results, { total_ms: 1 }, end);
}

const universal = {
  "tenet.toml": config,
  ".contracts/codec/CONTRACT.md": contract.replace('checks:\n  decode: ["bun", "test"]\n', ""),
};
check(
  "unrelated orphan findings leave a verified example eligible, missing checks do not",
  function* () {
    const project = yield* checkout(implementation, {
      ...universal,
      "src/shared/other.ts": "export const x=1;",
    });
    const last = yield* scanned(project, "all");
    expect(last.report.findings.map((f) => f.path)).toContain("src/shared/other.ts");
    yield* recommendation(project, last, example);
    yield* recommendation(project, yield* scanned(project, [existing]), null);
  },
);

check("a cycle blocks the nomination even when the finding names the first member", function* () {
  const project = yield* checkout("import './a'; " + implementation, {
    ...universal,
    "src/a.ts": "import './decode';",
  });
  const last = yield* scanned(project, "all");
  expect(
    last.report.findings.some(
      (f) => f.path === "src/a.ts" && f.clause.endsWith("#acyclic-components"),
    ),
  ).toBe(true);
  yield* recommendation(project, last, null);
});
