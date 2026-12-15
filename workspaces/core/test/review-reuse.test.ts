import { Effect, Exit, Scope } from "effect";
import assert from "node:assert/strict";
import { afterEach, expect, test } from "bun:test";
import { resolve } from "node:path";
import * as C from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import { Investigation } from "../src/review/boundary.ts";
import { wordingGaps } from "../src/review/authority.ts";
import { diff } from "../src/review/diff.ts";
import { graph } from "../src/review/graph.ts";
import { lookupProof, materializeProof, type ProofContext } from "../src/review/proof.ts";
import { readFile, search } from "../src/review/read.ts";
import { validateSubmission } from "../src/review/submit.ts";

let scope = Scope.makeUnsafe();
const run = <A, E>(work: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Scope.provide(work, scope));
const memos = new Map<string, unknown>();
let writes = 0;
const cache: NonNullable<C.Open["cache"]> = {
  load: (id) => Effect.sync(() => memos.get(id)),
  replace: (id, memo) =>
    Effect.sync(() => {
      writes++;
      memos.set(id, structuredClone(memo));
    }),
  dependents: () => Effect.succeed([]),
};

afterEach(async () => {
  await Effect.runPromise(Scope.close(scope, Exit.void));
  scope = Scope.makeUnsafe();
  memos.clear();
});

const policy =
  '---\nid: api\nkind: package\nowner: team\ngoverns: ["api.ts"]\n---\n## The API returns a number {#numeric}';
const path = "api.ts";
const files = {
  ".contracts/api/CONTRACT.md": policy,
  [path]: "export function answer() {return 42}",
  "middle.ts": "import {answer} from './api'; export function middle(){return answer()}",
  "client.ts": "import './middle'; export const active = true",
  "other.ts": "export const unrelated = 0",
};

async function open(files: Record<string, string>) {
  const root = resolve(import.meta.dir, "../../../.contracts/product");
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  return run(C.openProject({ root, overlay, cache, base: null }, []));
}

async function prepare(edits: Record<string, string> = {}, base?: string) {
  const project = await open({ ...files, ...edits });
  if (base !== undefined) {
    project.base = (await open({ ...files, "notes.txt": base })).head;
    project.changes = [{ path: "notes.txt", kind: "edit" }];
  }
  const inventory = await run(C.compile(project, "all", "full"));
  const item = inventory.items.find((o) => o.cell === "head/head" && o.target === path);
  assert(item);
  return assignment(project, inventory, item);
}
function assignment(project: C.Project, inventory: C.Inventory, item: C.Obligation) {
  const investigation = new Investigation(project, item);
  const context: ProofContext = {
    investigation,
    mechanicalFingerprints: [E.semanticDigest("mechanical")],
    promptDigest: E.semanticDigest("skills+policy+tools+v1"),
    verifierConfig: {
      model: "provider/test",
      effort: "high",
      settingsDigest: E.semanticDigest("settings"),
    },
  };
  return { inventory, item, investigation, context };
}

type Job = Awaited<ReturnType<typeof prepare>>;

async function complete({ item, context, investigation }: Job) {
  const { side } = investigation;
  const citations = [
    { side, path, startLine: 1, startColumn: 34, endLine: 1, endColumn: 36, quote: "42" },
  ];
  const raw = { id: item.id, outcome: "holds", summary: "Numeric literal", citations, defects: [] };
  const assignment = { model: context.verifierConfig.model, items: [item] };
  const submission = await run(validateSubmission(raw, assignment, investigation));
  assert(submission.outcome === "holds");
  return run(materializeProof(item, submission, context));
}

async function check({ inventory, item }: Job, proof: E.Proof) {
  const result: E.ObligationAssessment = { id: item.id, outcome: "holds", proof };
  const sealed = await run(E.seal("R1", inventory, [result], { total_ms: 1 }, "finished"));
  const restored = await run(
    E.restore(sealed.bytes, sealed.manifest, (key) => Effect.succeed(sealed.objects.get(key))),
  );
  expect(restored.report.complete).toBe(true);
  expect(restored.report.coverage.reused).toBe(Number(proof.trace.reused));
}

async function lookup({ item, context }: Job) {
  return run(lookupProof(item, context));
}

test("lookups never persist a miss and warm verification skips review across unrelated edits", async () => {
  const job = await prepare();
  writes = 0;
  expect(await lookup(job)).toBeNull();
  expect(writes).toBe(0);
  const proof = await complete(job);
  expect(proof.trace.reused).toBe(false);
  await check(job, proof);
  for (const rerun of [
    await prepare(),
    await prepare({ "other.ts": "export const unrelated = 1" }),
  ]) {
    const hit = await lookup(rerun);
    assert(hit?.trace.reused);
    expect(hit.obligation).toBe(rerun.item);
    await check(rerun, hit);
  }
});

test("a transitive caller body change invalidates an otherwise unobserved dependency", async () => {
  await complete(await prepare());
  const edit = files["client.ts"].replace("true", "false");
  expect(await lookup(await prepare({ "client.ts": edit }))).toBeNull();
});

test("an implicit caller in another global script invalidates warm review", async () => {
  const scripts = {
    "tsconfig.json": '{"compilerOptions":{"moduleDetection":"legacy"}}',
    [path]: "function enable(on=true) {return 42}",
    "middle.ts": "enable(true)",
    "client.ts": "export {}",
  };
  await complete(await prepare(scripts));
  expect((await lookup(await prepare(scripts)))?.trace.reused).toBe(true);
  expect(await lookup(await prepare({ ...scripts, "middle.ts": "enable(false)" }))).toBeNull();
});

test("runtime file reads invalidate review with and without a literal search", async () => {
  const edits = {
    [path]: files[path] + '\nimport fs from "node:fs"; fs.readFileSync("flags.json");',
    "flags.json": "{}",
  };
  const changed = { ...edits, "flags.json": '{"disabled": true}' };
  const request = { side: "head", term: "disabled" } as const;
  await complete(await prepare(edits));
  expect(await lookup(await prepare(changed))).toBeNull();
  const job = await prepare(edits);
  expect(await run(search(request, job.investigation))).toEqual({ value: [], gaps: [] });
  await complete(job);
  expect((await lookup(await prepare(edits)))?.trace.reused).toBe(true);
  const next = await prepare(changed);
  expect(await lookup(next)).toBeNull();
  expect((await run(search(request, next.investigation))).value).toEqual([
    { path: "flags.json", line: 1, column: 3 },
  ]);
});

test("search reports binary files and truncated literal matches as gaps", async () => {
  const { investigation } = await prepare({
    "data.bin": "\0disabled",
    "many.txt": "disabled".repeat(5000),
  });
  const result = await run(search({ side: "head", term: "disabled" }, investigation));
  expect(result.gaps.join()).toContain("data.bin");
  expect(result.gaps.join()).toContain("many.txt");
  expect(result.value[0]?.path).toBe("many.txt");
});

test("a missing path and the first match of an empty search invalidate independently", async () => {
  const job = await prepare();
  const { investigation } = job;
  const result = await run(search({ side: "head", term: "firstMatch" }, investigation));
  expect(result).toEqual({ value: [], gaps: [] });
  await expect(
    run(readFile({ side: "head", path: "optional.txt" }, investigation)),
  ).rejects.toThrow();
  await complete(job);
  expect((await lookup(await prepare()))?.trace.reused).toBe(true);
  expect(await lookup(await prepare({ "other.ts": "export const firstMatch = 1" }))).toBeNull();
  expect(await lookup(await prepare({ "optional.txt": "now present" }))).toBeNull();
  const added = await prepare({ ".env.example": "firstMatch", "config.yml": "firstMatch" });
  expect(await lookup(added)).toBeNull();
  const hits = await run(search({ side: "head", term: "firstMatch" }, added.investigation));
  expect(hits.value.map((hit) => hit.path)).toEqual([".env.example", "config.yml"]);
  expect(await lookup(await prepare({ "config.yml": "other" }))).toBeNull();
  expect(await lookup(await prepare({ "other.ts": "export const unrelated = 1" }))).toBeNull();
});

test("an empty implementation set is revalidated", async () => {
  const edits = { "port.ts": "export interface Port { run():void }" };
  const job = await prepare(edits);
  const request = { side: "head", operation: "implementations", input: "port.ts#Port" } as const;
  expect(await run(graph(request, job.investigation))).toEqual({ value: [], gaps: [] });
  await complete(job);
  expect((await lookup(await prepare(edits)))?.trace.reused).toBe(true);
  const added = {
    ...edits,
    "other.ts": "import {Port} from './port'; class Local implements Port {run(){}}",
  };
  expect(await lookup(await prepare(added))).toBeNull();
});

test("a path-limited diff tracks the two revisions independently", async () => {
  const edit = { "notes.txt": "new\n" };
  const job = await prepare(edit, "old\n");
  const patch = await run(diff({ path: "notes.txt" }, job.investigation));
  expect(patch.value).toContain("@@ -1,1 +1,1 @@\n-old\n+new\n");
  await complete(job);
  expect((await lookup(await prepare(edit, "old\n")))?.trace.reused).toBe(true);
  expect(await lookup(await prepare(edit, "older\n"))).toBeNull();
  expect(await lookup(await prepare({ "notes.txt": "newer\n" }, "old\n"))).toBeNull();
});

test("skill, verifier, policy and mechanical changes prevent reuse", async () => {
  await complete(await prepare());
  const { item, context } = await prepare();
  const other = E.semanticDigest("changed");
  for (const change of [
    { promptDigest: other },
    { verifierConfig: { ...context.verifierConfig, effort: "low" } },
    { mechanicalFingerprints: [other] },
  ]) {
    expect(await run(lookupProof(item, { ...context, ...change }))).toBeNull();
  }
  const revised = await prepare({ ".contracts/api/CONTRACT.md": policy + "\nReturn 43." });
  expect(revised.item.id).toBe(item.id);
  expect(await lookup(revised)).toBeNull();
});

test("a base graph search cannot reuse the head result for the same term", async () => {
  const term = "needle";
  const edits = { "notes.txt": "new", "other.ts": "export const needle = 1" };
  const job = await prepare(edits, "old");
  expect((await run(search({ side: "base", term }, job.investigation))).value).toEqual([]);
  expect((await run(search({ side: "head", term }, job.investigation))).value).toHaveLength(1);
  await complete(job);
  expect((await lookup(await prepare(edits, "old")))?.trace.reused).toBe(true);
  const change = await open({ ...files, ...edits, "notes.txt": "old" });
  const updated = await open({ ...files, ...edits });
  updated.base = change.head;
  const next = new Investigation(updated, job.item);
  expect(await run(lookupProof(job.item, { ...job.context, investigation: next }))).toBeNull();
});

test("partial graph discovery widens reuse checks to unobserved files", async () => {
  const edits = { "client.ts": "import(name)", "notes.txt": "before" };
  await complete(await prepare(edits));
  expect((await lookup(await prepare(edits)))?.trace.reused).toBe(true);
  expect(await lookup(await prepare({ ...edits, "notes.txt": "after" }))).toBeNull();
});

test("only the shared authority reason escalates wording across four policy and code cells", async () => {
  const project = await open(files);
  const prior = await open({
    ...files,
    ".contracts/api/CONTRACT.md": policy + "\nReturn the original value.",
  });
  project.base = prior.head;
  const inventory = await run(C.compile(project, "all", "full"));
  const authority = inventory.items.find(
    (o) => o.scope === "policy" && o.subject === "api#numeric",
  );
  assert(authority);
  const { id, subject } = authority;
  const gaps = (reason: string) =>
    run(
      wordingGaps({
        project,
        inventory,
        emit: () => Effect.void,
        mechanical: () => Effect.succeed([{ id, outcome: "unverified", reason }]),
      }),
    );
  const reason = C.AUTHORITY_ESCALATION_REASON + subject;
  expect((await gaps(reason)).get(id)?.wording.map((w) => w.side)).toEqual(["base", "head"]);
  expect((await gaps(reason + "?")).size).toBe(0);
  const semantic = inventory.items.filter((o) => o.binding.kind === "semantic");
  expect(semantic.map((o) => o.cell)).toEqual(["base/base", "base/head", "head/base", "head/head"]);
  const results: E.ObligationAssessment[] = [];
  for (const item of semantic) {
    const proof = await complete(assignment(project, inventory, item));
    results.push({ id: item.id, outcome: "holds", proof });
  }
  const { report, manifest } = await run(
    E.seal("R1", inventory, results, { total_ms: 1 }, "finished"),
  );
  expect(report.coverage.holds).toBe(2);
  expect(manifest.comparisons?.filter((row) => row.outcome === "holds")).toHaveLength(2);
});
