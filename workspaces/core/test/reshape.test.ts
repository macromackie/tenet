import { fingerprint, makeJsonlTracerLayer } from "../src/kernel/index.ts";
import { expect, test } from "bun:test";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as C from "../src/contracts/index.ts";
import {
  analyzers,
  selectStandards,
  standards,
  planSync,
  applySync,
  type SyncPlan,
} from "../src/packs/index.ts";
import { Effect, Exit, type Scope } from "effect";

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

const directory = () =>
  Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "tenet-reshape-"))),
    (root) => Effect.promise(() => rm(root, { recursive: true, force: true })),
  );

const contract = ".contracts/example/CONTRACT.md";
const policy = `---
id: example
owner: team
kind: function
governs: ["**/*.ts"]
---
## Demo {#demo}`;
const large = "export function huge(){\n" + "// line\n".repeat(299) + "}\n";
const tree = {
  "package.json": "{}",
  [contract]: policy,
  "a.ts": 'import "./b"; import "./z";\n' + large,
  "b.ts": 'import "./a"; eval(code); eval(other)',
  "z.ts": 'import "./z"; eval(code);\n' + large,
  "utils/x.ts": "export {}",
  "utils/y.ts": "export {}",
  "pkg/shared/a.ts": "export {}",
  "src/types/b.ts": "export {}",
  "common/c.ts": "export {}",
  "unsafe/raw.ts": "export const raw = () => eval(raw)",
  "type.ts": 'import type {X} from "./type"',
};

const preview = Effect.fnUntraced(function* (root: string, files: Record<string, string>) {
  const project = yield* open(files, root);
  const { head } = project;
  const selected = yield* selectStandards(head);
  expect(head.policy.config).toBeNull();
  const policy = yield* C.reshapePolicy(head.policy, selected);
  const view = { ...head, policy };
  const inventory = yield* C.compile({ ...project, head: view }, "all", "reshape");
  const get: C.Analysis["read"]["get"] = (query, input) =>
    Effect.map(head.runtime.run(query, input), (trace) => trace.value);
  const observations = new Map<string, C.Observation>();
  for (const item of inventory.items) {
    const observation = yield* analyzers.inspect({ ...view, read: { get } }, item);
    observations.set(item.clause, observation);
  }
  return { observations, selected: selected.map((s) => s.id) };
});

scenario(
  "preview reports cycles, self-loops, sizes, unowned directories and operations in dependency order",
  function* () {
    const { observations, selected } = yield* preview(yield* directory(), tree);
    expect(selected).toEqual(["universal@1", "typescript@1"]);
    expect([...observations.keys()]).toEqual(C.ReshapeAction.literals.map(C.reshapeClause));
    for (const result of observations.values()) expect(result.gap).toBeNull();
    const paths = (name: C.ReshapeAction) =>
      observations.get(C.reshapeClause(name))?.failures.map((d) => d.path);
    expect(paths("cycle")).toEqual(["z.ts", "a.ts"]);
    expect(paths("ceiling")).toEqual(["z.ts", "z.ts", "a.ts", "a.ts"]);
    expect(paths("hazard")).toEqual(["unsafe/raw.ts", "unsafe/raw.ts", "z.ts", "b.ts", "b.ts"]);
    expect(paths("orphan")?.sort()).toEqual(["common/", "pkg/shared/", "src/types/", "utils/"]);
    expect(observations.get(C.reshapeClause("example"))).toMatchObject({
      failures: [],
      support: {
        advisories: [
          { kind: "example", subject: contract },
          { kind: "example", subject: "package.json" },
        ],
      },
    });
    expect(observations.get(C.reshapeClause("graduation"))).toMatchObject({
      failures: [],
      support: { advisories: [{ kind: "graduation", detail: expect.stringContaining("eval") }] },
    });
  },
);

scenario("preview accepts a verified nomination and blocks an invalid one", function* () {
  const root = yield* directory();
  const files = {
    "package.json": "{}",
    [contract]: policy.replace("owner:", "example: src/demo.ts\nowner:"),
  };
  const valid = yield* preview(root, { ...files, "src/demo.ts": "export function demo(){}" });
  expect(valid.observations.get(C.reshapeClause("example"))).toMatchObject({
    gap: null,
    failures: [],
    support: { advisories: [] },
  });
  const invalid = yield* preview(root, {
    ...files,
    "src/demo.ts": "export type demo = () => number",
  });
  expect(invalid.observations.get(C.reshapeClause("example"))?.failures).toMatchObject([
    { path: "src/demo.ts" },
  ]);
});

scenario(
  "preview is independent of local history and leaves unadopted trees untouched",
  function* () {
    const root = yield* directory();
    const history = join(root, ".tenet");
    yield* Effect.promise(() => mkdir(history));
    yield* Effect.promise(() => writeFile(join(history, "playbook.md"), "Stale proposal"));
    const before = yield* preview(root, tree);
    expect(yield* Effect.promise(() => readdir(root))).toEqual([".tenet"]);
    yield* Effect.promise(() => rm(history, { recursive: true }));
    expect(yield* preview(root, tree)).toEqual(before);
    expect(yield* Effect.promise(() => readdir(root))).toEqual([]);
  },
);

scenario(
  "selection detects manifestless languages and missing graph facts stay unverified",
  function* () {
    const { observations, selected } = yield* preview(yield* directory(), {
      "src/a.py": "def f(): pass",
      "lib.rs": "pub fn f() {}",
      "bad.ts": 'import "./absent"',
    });
    expect(selected).toEqual(["universal@1", "typescript@1", "python@1", "rust@1"]);
    expect(observations.get(C.reshapeClause("cycle"))?.gap).toContain("absent");
    expect(observations.get(C.reshapeClause("graduation"))).toMatchObject({
      failures: [],
      support: { advisories: [] },
    });
  },
);

scenario(
  "reshape previews the supplied standards without adoption, comparisons or tool bindings",
  function* () {
    const project = yield* C.openPreview({ root: yield* directory(), overlay: [] }, standards);
    expect(project.base).toBe(project.head);
    const inventory = yield* C.compile(project, "all", "reshape");
    expect(inventory).toEqual(yield* C.compile(project, "all", "reshape"));
    expect(project.head.policy.config).toBeNull();
    expect(new Set((yield* C.reshapePolicy(project.head.policy)).packs)).toEqual(
      new Set(standards),
    );
    expect(inventory.policy).toBe((yield* C.reshapePolicy(project.head.policy)).digest);
    expect(
      inventory.items.every((o) => o.cell === "head/head" && o.binding.kind === "embedded"),
    ).toBe(true);
    expect(inventory.items.map((o) => o.clause)).toEqual(
      C.ReshapeAction.literals.map(C.reshapeClause),
    );
    expect(yield* Effect.flip(C.compile(project, "changed", "reshape"))).toBeInstanceOf(
      C.ContractValidationError,
    );
  },
);

scenario("active packs bind each domain independently of analyzer output", function* () {
  const domains = C.Rule.fields.domain.literals;
  const rules = domains.map((domain): C.Rule => ({
    domain,
    clause: "std#" + domain,
    scope: "check",
    text: domain,
    tool: domain === "package" ? "tsc" : null,
  }));
  const standard: C.Standard = { id: "universal@1", digest: fingerprint(rules), rules };
  const files = {
    "tenet.toml": 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"',
    [contract]: policy,
    "package.json": "{}",
    "src/a.ts": "import './b'",
    "src/b.ts": "export const b = 1",
  };
  const root = yield* directory();
  const project = yield* open(files, root, [standard]);
  const { items } = yield* C.compile(project, "all", "mechanical");
  const updated = yield* open(files, root, [
    { ...standard, digest: fingerprint("new implementation") },
  ]);
  const next = yield* C.compile(updated, "all", "mechanical");
  for (const domain of domains) {
    const item = items.find((o) => o.clause === "std#" + domain && o.cell === "head/head");
    expect(item?.binding.kind).toBe(domain === "package" ? "native" : "embedded");
    const revised = next.items.find((o) => o.id === item?.id);
    expect(revised?.requirement).not.toBe(item?.requirement);
  }
});

function open(files: Record<string, string>, root: string, packs = standards) {
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  return C.openProject({ root, overlay, base: null, cache: null }, packs);
}

scenario(
  "sync preserves declarations and existing packs, detects conflicts and rejects stale plans",
  function* () {
    const config = 'version=1\n[pack]\nuse=["universal@1","rust@1"]\n[policy]\nprofile="strict"';
    const hazard =
      '\n[[hazard]]\nid="raw"\npath="src/unsafe/raw.ts"\nentry="src/api.ts"\nrule="eval"\nowner="team"\nreason="ffi"\nremoval="stable API"\n[hazard.tests]\ncontainment=["bun","test","contain"]\nfailure=["bun","test","failure"]';
    const root = yield* directory();
    const path = join(root, "tenet.toml");
    const before = "# local policy\n" + config + hazard;
    yield* Effect.promise(() => writeFile(path, before));
    const files = { "x.ts": "", "x.py": "", "tsconfig.json": "{}", ".prettierrc": "{}" };
    const plan = yield* planSync((yield* open(files, root)).head);
    expect(yield* Effect.promise(() => Bun.file(path).text())).toBe(before);
    expect(plan.conflicts.join()).toContain("tsconfig");
    expect(plan.conflicts.join()).toContain("prettierrc");
    expect(plan.after).toContain("# local policy");
    expect((yield* C.parseConfig(plan.after)).hazard).toEqual(
      (yield* C.parseConfig(before)).hazard,
    );
    expect(plan.selected.map((p) => p.id)).toEqual(["universal@1", "typescript@1", "rust@1"]);
    const cancellation = yield* Effect.promise(() =>
      Effect.runPromiseExit(applySync(root, plan), { signal: AbortSignal.abort() }),
    );
    expect(Exit.hasInterrupts(cancellation)).toBe(true);
    expect(yield* Effect.promise(() => readdir(root))).toEqual(["tenet.toml"]);
    expect(yield* applySync(root, plan)).toBe("unchanged");
    expect(yield* Effect.promise(() => Bun.file(path).text())).toBe(before);
    const clean = {
      "x.ts": "",
      "tsconfig.json": '{"compilerOptions":{"strict":true,"noUncheckedIndexedAccess":true}}',
    };
    const ready = yield* planSync((yield* open(clean, root)).head);
    expect(yield* applySync(root, ready)).toBe("updated");
    const repeat = yield* planSync((yield* open(clean, root)).head);
    expect(yield* applySync(root, repeat)).toBe("unchanged");
    yield* Effect.promise(() => writeFile(path, "# concurrent edit"));
    expect((yield* Effect.flip(applySync(root, repeat))).message).toContain("Concurrent");
    expect(yield* Effect.promise(() => Bun.file(path).text())).toBe("# concurrent edit");
  },
);

scenario(
  "fresh adoption selects only detected languages and checks the missing-file precondition",
  function* () {
    const root = yield* directory();
    const plan = yield* planSync((yield* open({ "src/lib.rs": "" }, root)).head);
    expect(plan.before).toBeNull();
    expect((yield* C.parseConfig(plan.after)).pack.use).toEqual(["universal@1", "rust@1"]);
    expect(yield* applySync(root, plan)).toBe("updated");
    expect((yield* Effect.flip(applySync(root, plan))).message).toContain("Concurrent");
  },
);

scenario("pack spans report successful analysis and failed sync validation", function* () {
  const root = yield* directory();
  const spans = new Map<string, string>();
  const tracer = makeJsonlTracerLayer((span) => spans.set(span.name, span.status));
  const project = yield* open({ "x.ts": "export const x=1" }, root);
  const plan = yield* planSync(project.head).pipe(Effect.provide(tracer));
  const invalid: SyncPlan = { ...plan, selected: [plan.selected[0], ...plan.selected] };
  const failure = yield* Effect.flip(applySync(root, invalid).pipe(Effect.provide(tracer)));
  expect(failure._tag).toBe("PackValidationError");
  expect(yield* Effect.promise(() => readdir(root))).toEqual([]);
  yield* preview(root, tree).pipe(Effect.provide(tracer));
  for (const name of ["inspect", "selectStandards", "planSync"])
    expect(spans.get("tenet.packs." + name)).toBe("ok");
  expect(spans.get("tenet.packs.applySync")).toBe("error");
});
