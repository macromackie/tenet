import { Deferred, Effect, Exit, Fiber, Scope } from "effect";
import assert from "node:assert/strict";
import { Assignments } from "../src/review/tracing.ts";
import { withHarness } from "../src/review/harness.ts";
import { createAssistantMessageEventStream, fauxAssistantMessage } from "@earendil-works/pi-ai";
import { createRegistry } from "@earendil-works/pi-durable";
import { Budget } from "../src/review/budget.ts";
import { prepareModels } from "../src/review/models.ts";
import { afterEach, expect, test } from "bun:test";
import { resolve } from "node:path";
import * as C from "../src/contracts/index.ts";
import type { Progress } from "../src/evidence/index.ts";
import * as R from "../src/review/index.ts";
import { standards, analyzers } from "../src/packs/index.ts";

let scope = Scope.makeUnsafe();
const run = <A, E>(work: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Scope.provide(work, scope));
afterEach(async () => {
  await Effect.runPromise(Scope.close(scope, Exit.void));
  scope = Scope.makeUnsafe();
});

function execute(job: R.ReviewJob, provider: R.ReviewProvider = {}) {
  return run(R.execute(job).pipe(Effect.provide(R.reviewProviderLayer(provider))));
}
async function fixture(mode: C.Mode, files: Record<string, string> = {}) {
  const root = resolve(import.meta.dir, "../../../.contracts/product");
  const text =
    '---\nid: example\nkind: package\nowner: team\ngoverns: ["src/**"]\nchecks: {test: [bun, test]}\n---\n## Review {#review}\n## Run tests {#test}';
  const overlay = [
    { path: ".contracts/example/CONTRACT.md", text },
    {
      path: "tenet.toml",
      text: 'version = 1\n[pack]\nuse=["universal@1","typescript@1","python@1","rust@1"]\n[policy]\nprofile="strict"',
    },
    ...Object.entries({ "src/a.ts": "", "src/b.ts": "", ...files }).map(([path, text]) => ({
      path,
      text,
    })),
  ];
  const project = await run(C.openProject({ root, base: null, cache: null, overlay }, standards));
  const inventory = await run(C.compile(project, "all", mode));
  const events: Progress[] = [];
  const emit = (e: Progress) => Effect.sync(() => void events.push(e));
  return { project, inventory, events, emit };
}

test("mechanical mode groups semantic subjects without scheduling review", async () => {
  const job = await fixture("mechanical");
  expect(R.selectSemantic(job.inventory)).toEqual([]);
  expect((await execute(job)).results).toEqual([]);
  expect(job.events).toEqual([]);
});

test("full review reports each semantic obligation once", async () => {
  const job = await fixture("full");
  const selected = R.selectSemantic(job.inventory);
  const outcome = "unverified",
    reason = "Semantic review requires a configured model provider";
  expect(selected.map((o) => o.subject)).toEqual(["src/a.ts", "src/b.ts"]);
  expect(selected.every((o) => o.clause === "example#review")).toBe(true);
  expect(await execute(job)).toEqual({
    results: selected.map(({ id }) => ({ id, outcome, reason })),
    end: "finished",
    error: null,
    costUsd: 0,
  });
  expect(job.events).toEqual(selected.map(({ id }) => ({ id, outcome, failures: [] })));
});

test("cancellation retains only published assessments", async () => {
  const job = await fixture("full");
  const exit = await Effect.runPromiseExit(
    R.execute({ ...job, emit: (event) => Effect.andThen(job.emit(event), Effect.interrupt) }).pipe(
      Effect.provide(R.reviewProviderLayer()),
    ),
  );
  expect(Exit.hasInterrupts(exit)).toBe(true);
  expect(job.events).toHaveLength(1);
});

function analysis(project: C.Project): C.Analysis {
  const { head } = project;
  return {
    ...head,
    read: { get: (q, input) => Effect.map(head.runtime.run(q, input), (t) => t.value) },
  };
}

test("review uses the twelve declared module boundaries", async () => {
  const edges = {
    kernel: [],
    snapshot: ["kernel"],
    graph: ["kernel", "snapshot"],
    contracts: ["kernel", "snapshot", "graph"],
    packs: ["snapshot", "graph", "contracts"],
    evidence: ["kernel", "contracts"],
    storage: ["kernel", "evidence"],
    sandbox: ["snapshot"],
    mechanical: ["kernel", "contracts", "evidence", "sandbox"],
    review: ["contracts", "evidence"],
    guide: ["graph", "contracts", "evidence"],
    cli: ["guide", "review", "mechanical", "storage", "packs", "evidence", "contracts"],
  };
  const root = resolve(import.meta.dir, "../../../.contracts/product");
  const overlay = Object.entries(edges).map(([name, deps]) => ({
    path: `workspaces/core/src/${name}/index.ts`,
    text: deps.map((dep) => `import "../${dep}/index.ts";`).join("\n") + "\nexport {};",
  }));
  for (const path of ["tenet.toml", ".contracts/engineering/CONTRACT.md"])
    overlay.push({ path, text: await Bun.file(resolve(root, "../..", path)).text() });
  const project = await run(C.openPreview({ root, overlay }, standards));
  const { items } = await run(C.compile(project, "all", "mechanical"));
  const dag = items.find((o) => o.cell === "head/head" && o.clause === "universal@1#module-dag");
  assert(dag);
  const result = await run(analyzers.inspect(analysis(project), dag));
  expect(result).toMatchObject({ failures: [], gap: null });
  expect(project.head.policy.topology?.edges).toEqual(edges);
});

test("mixed inventory partitions semantic work without spurious language or cycle checks", async () => {
  const { inventory } = await fixture("mechanical", {
    "src/a.ts": "import type {Api} from './b'; export type {Api}",
    "src/b.ts": "import type {Api as A} from './a'; export interface Api {}",
    "README.md": "",
    "data.json": "{}",
    "tool.py": "",
    "lib.rs": "",
    "bun.lock": "",
  });
  const subjects = (clause: string) =>
    inventory.items.filter((o) => o.clause === clause).map((o) => o.subject);
  expect(subjects("typescript@1#explicit-exports")).toEqual(["src/a.ts", "src/b.ts"]);
  expect(subjects("python@1#package-boundaries")).toEqual(["tool.py"]);
  expect(subjects("rust@1#unsafe-containment")).toEqual(["lib.rs"]);
  expect(subjects("universal@1#file-ceiling")).toEqual([
    "lib.rs",
    "src/a.ts",
    "src/b.ts",
    "tool.py",
  ]);
  expect(subjects("universal@1#function-ceiling")).toEqual([]);
  expect(subjects("universal@1#acyclic-components")).toEqual([]);
  expect(inventory.omitted?.flatMap((g) => g.subjects)).toEqual(["src/a.ts", "src/b.ts"]);
});

test("unresolved discovery and missing topology stay visible to mechanical verification", async () => {
  const job = await fixture("mechanical", {
    "package.json": "{",
    "src/a.ts": "import(name)",
    ".contracts/engineering/CONTRACT.md":
      '---\nid: engineering\nowner: team\nkind: package\ngoverns: ["src/**"]\n---\n## Modules {#module-dag}',
  });
  const ctx = analysis(job.project);
  const { items } = job.inventory;
  expect(items.some((o) => o.clause === "universal@1#function-ceiling")).toBeFalse();
  for (const clause of [
    "universal@1#module-dag",
    "universal@1#acyclic-components",
    "typescript@1#tsc",
  ]) {
    const item = items.find((o) => o.clause === clause && o.binding.kind === "embedded");
    assert(item);
    expect((await run(analyzers.inspect(ctx, item))).gap).toBeTruthy();
    expect(R.selectSemantic(job.inventory)).not.toContain(item);
  }
  expect(items.some((o) => o.binding.kind === "native" && o.binding.tool === "tsc")).toBe(true);
});

test("a changed parent invalidates a semantic projection without changing its identity", async () => {
  async function projected(parent: string) {
    const job = await fixture("full", {
      ".contracts/parent/CONTRACT.md":
        '---\nid: parent\nowner: team\nkind: package\ngoverns: ["other/**"]\n---\n## Parent {#promise}\n' +
        parent,
      ".contracts/child/CONTRACT.md":
        '---\nid: child\nowner: team\nkind: package\ngoverns: ["src/**"]\n---\n## Child {#promise}\nImplements [Parent](../parent/CONTRACT.md#promise).',
    });
    const item = R.selectSemantic(job.inventory).find((o) => o.clause === "child#promise");
    assert(item);
    return item;
  }
  const original = await projected("Keep every result.");
  const revised = await projected("Keep successful results.");
  expect(original.id).toBe(revised.id);
  expect(original.requirement).not.toBe(revised.requirement);
});

const limits = { maxTokens: 1e6, maxSpawns: 20, maxUsd: 1, maxConcurrency: 4, maxWallMs: 10000 };
function options(thinkingLevel: R.ModelChoice["thinkingLevel"] = "off") {
  const choice = { model: { provider: "faux", modelId: "faux-1" }, thinkingLevel };
  return {
    coordinator: choice,
    tiers: { fast: choice, standard: choice, deep: choice },
    limits,
    classify: false,
  };
}

test("eight simultaneous provider requests share four slots even outside child dispatch", async () => {
  const budget = await run(Budget.make(limits));
  let live = 0;
  let peak = 0;
  const layer = R.reviewProviderLayer({
    stream() {
      const stream = createAssistantMessageEventStream();
      peak = Math.max(peak, ++live);
      setImmediate(() => {
        live--;
        const message = fauxAssistantMessage("Done");
        stream.push({ type: "done", reason: "stop", message });
        stream.end(message);
      });
      return stream;
    },
  });
  const assignments = new Assignments({ role: "coordinator", id: "batch" });
  const models = await run(
    prepareModels(options(), budget, assignments).pipe(Effect.provide(layer)),
  );
  const model = models?.getModel("faux", "faux-1");
  assert(models && model);
  const responses = await run(
    withHarness({ models, registry: createRegistry() }, undefined, (harness) =>
      Effect.gen(function* () {
        yield* budget.open(harness);
        return yield* Effect.forEach(
          Array.from({ length: 8 }),
          () => Effect.promise(() => models.completeSimple(model, { messages: [] })),
          { concurrency: "unbounded" },
        );
      }),
    ),
  );
  expect(responses.filter((m) => m.stopReason === "stop")).toHaveLength(8);
  expect(peak).toBe(4);
  expect(live).toBe(0);
});

test("an unavailable model or unsupported effort never falls back to paid inference", async () => {
  const job = await fixture("full");
  let calls = 0;
  const stream = () => {
    calls++;
    return createAssistantMessageEventStream();
  };
  for (const provider of [{}, { stream }]) {
    const result = await execute({ ...job, options: options("max") }, provider);
    expect(result.results.map((r) => r.outcome)).toEqual(["unverified", "unverified"]);
    expect(result.costUsd).toBe(0);
    expect(result.end).toBe("finished");
  }
  expect(calls).toBe(0);
});

test("base-code review results are recorded without actionable progress", async () => {
  const job = await fixture("full");
  const [item] = R.selectSemantic(job.inventory);
  assert(item);
  const inventory: typeof job.inventory = {
    ...job.inventory,
    items: [{ ...item, cell: "head/base" }],
  };
  const result = await execute({ ...job, inventory });
  expect(result.results).toMatchObject([{ id: item.id, outcome: "unverified" }]);
  expect(job.events).toEqual([]);
});

test("interrupting an active session drains the provider before returning", async () => {
  const job = await fixture("full");
  const started = Deferred.makeUnsafe<void>();
  let aborted = false;
  const stream: R.StreamFn = (...[, , settings]) => {
    settings?.signal?.addEventListener("abort", () => {
      aborted = true;
    });
    Effect.runSync(Deferred.succeed(started, undefined));
    return createAssistantMessageEventStream();
  };
  const work = R.execute({ ...job, options: options() }).pipe(
    Effect.provide(R.reviewProviderLayer({ stream })),
  );
  await run(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(work);
      yield* Deferred.await(started);
      yield* Fiber.interrupt(fiber);
    }),
  );
  expect(aborted).toBe(true);
  expect(job.events).toEqual([]);
});

test("invalid limits fail before dispatch", async () => {
  const job = await fixture("full");
  const invalid = { ...options(), limits: { ...limits, maxUsd: NaN } };
  await expect(execute({ ...job, options: invalid })).rejects.toBeInstanceOf(R.ReviewBudgetError);
  expect(job.events).toHaveLength(0);
});
