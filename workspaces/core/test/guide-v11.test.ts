import { fingerprint } from "../src/kernel/index.ts";
import { afterEach, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import { Effect, Schema } from "effect";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { version } from "../package.json";
import check from "../schemas/check.schema.json";
import status from "../schemas/status.schema.json";
import { SyncPlan } from "../src/packs/index.ts";
import { main, type Exit, type PreviewReport } from "../src/cli/index.ts";
import { ReshapeAction } from "../src/contracts/index.ts";
import { Status } from "../src/guide/index.ts";

const ajv = new Ajv2020({ strict: true });
const validStatus = ajv.compile<Status>(status);
const validSync = Schema.is(SyncPlan);
const validPreview = ajv.compile<PreviewReport>(check);
const preview = ["check", "--all", "--reshape"];
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "tenet-guide-"));
  roots.push(root);
  for (const [name, contents] of Object.entries(files)) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  return async (args: string[], expected: Exit = 0) => {
    let out = "";
    let err = "";
    const exit = await Effect.runPromise(
      main(args, version, {
        cwd: () => root,
        out: (s) => (out += s),
        err: (s) => (err += s),
      }),
    );
    expect(exit, err || out.slice(0, 300)).toBe(expected);
    return out;
  };
}

test("a shared workspace package owns its source and keeps dev imports out of production", async () => {
  const pkg = "packages/shared/mail/";
  const run = fixture({
    "package.json": '{"private":true,"workspaces":["packages/shared/*"]}',
    [pkg + "package.json"]: JSON.stringify({
      name: "@exo/mail",
      dependencies: { runtime: "*" },
      devDependencies: { "@exo/testing": "*" },
    }),
    [pkg + ".gitattributes"]: "src/wire/** linguist-generated",
    [pkg + "src/mail.ts"]: "export const mail = 1;",
    [pkg + "src/mail.test.ts"]: "// @generated\nexport {};",
  });
  async function guide(file: string) {
    const data: unknown = JSON.parse(await run(["status", pkg + file, "--json"]));
    if (!validStatus(data)) throw Error(ajv.errorsText(validStatus.errors));
    return data.guide;
  }
  expect(await guide("src/mail.ts")).toMatchObject({
    owner: "@exo/mail",
    placement_conforms: true,
    allowed_dependencies: ["runtime"],
  });
  expect((await guide("src/shared/utils.ts"))?.placement_conforms).toBe(false);
  for (const file of ["src/new.spec.ts", "scripts/run.ts"])
    expect((await guide(file))?.allowed_dependencies).toEqual(["@exo/testing", "runtime"]);
  for (const file of ["src/wire/new.ts", "src/mail.test.ts"]) {
    expect((await guide(file))?.allowed_dependencies).toEqual(["runtime"]);
    expect(await run(["status", pkg + file])).toMatch(/generated/i);
  }
});

test("migration inventory survives legacy metadata without adopting or awarding advice", async () => {
  const run = fixture({
    ".contracts/001-function-size/CONTRACT.md":
      "---\nname: function-size\npaths: [src/**]\n---\n# Size",
    ".contracts/002-mail/CONTRACT.md": "---\nname: mail\n---\n# Mail",
    ".tenet.lock": "old",
    "src/index.ts": "export const ok = true;",
  });
  const result: unknown = JSON.parse(await run(["status", "--json"]));
  expect(Schema.is(Status)(result)).toBe(true);
  expect(result).toMatchObject({
    repository: {
      contracts: 0,
      legacy: { count: 2, packCovered: 0, localProduct: 2 },
      next_action: expect.stringContaining("sync --dry-run"),
    },
  });
  for (const args of [["status"], ["sync", "--dry-run"]])
    expect(await run(args)).toMatch(/2 legacy/i);
  const plan: unknown = JSON.parse(await run(["sync", "--dry-run", "--json"]));
  expect(validSync(plan)).toBe(true);
  expect(plan).toMatchObject({ legacy: { count: 2, packCovered: 0, localProduct: 2 } });
  const report: unknown = JSON.parse(await run([...preview, "--json"]));
  if (!validPreview(report)) throw Error(ajv.errorsText(validPreview.errors));
  expect(report.coverage.requested).toBe(ReshapeAction.literals.length);
  expect(report.coverage.holds).toBe(report.coverage.requested);
  expect(report.roadmap.steps.some((s) => s.advisory)).toBe(true);
  expect(existsSync(join(roots[0] ?? "", "tenet.toml"))).toBe(false);
});

test("conflicting adoption signals failure on both update and repeat", async () => {
  const run = fixture({ ".prettierrc": "{}" });
  expect(await run(["sync", "--dry-run"])).toContain(".prettierrc");
  expect(await run(["sync"], 1)).toContain(".prettierrc");
  expect(JSON.parse(await run(["sync", "--json"], 1))).toMatchObject({
    before: null,
    written: false,
    changed: true,
    conflicts: [expect.stringContaining(".prettierrc")],
  });
});

test("large previews show the highest priorities and keep every advisory out of coverage", async () => {
  const run = fixture({
    "package.json": '{"name":"mailer"}',
    "src/a.ts": 'import "./b";\nexport function load() { try { run() } catch { return false } }',
    ".local/cache.ts": 'import "./cache";',
    "src/b.ts": 'import "./a";',
    "src/large.ts": "export {};\n" + "// padding\n".repeat(301),
    "src/network.ts": "export {};\n" + "fetch('/endpoint');\n".repeat(22),
  });
  const text = await run(preview, 1);
  const report: unknown = JSON.parse(await run([...preview, "--json"], 1));
  if (!validPreview(report)) throw Error(ajv.errorsText(validPreview.errors));
  const { steps } = report.roadmap;
  expect(steps.slice(0, 3).map((step) => step.kind)).toEqual(["cycle", "complexity", "ceiling"]);
  expect(steps.at(-1)?.subject).toBe(".local/cache.ts");
  expect(steps.flatMap((step) => step.findingIds)).toEqual(report.findings.map((f) => f.id));
  const scans = new Set<string>(report.obligations.map((row) => row.id));
  expect(report.coverage).toMatchObject({ requested: 6, holds: 4, violated: 2 });
  for (const step of steps.filter((s) => s.advisory))
    expect(scans.has(step.source ?? "")).toBe(true);
  expect(text).toContain("hazard (22)");
  expect(text).toContain("mailer (" + steps.length + ")");
  expect(text.match(/^\d+\. /gmu)).toHaveLength(15);
  expect(text).toContain(steps.length - 15 + " more across 1 package");
  expect(text).toContain("--json");
});

test("a declared topology violation is backed by a mechanical boundary scan", async () => {
  const run = fixture({
    ".contracts/design/CONTRACT.md": `---
id: design
owner: team
kind: package
governs: ["src/**"]
---
## Design {#layers}
| Module | Root | Allowed dependencies |
| --- | --- | --- |
| a | src | none |
| b | src | a |`,
    "src/a/index.ts": 'import "../b/index.ts";',
    "src/b/index.ts": "export const value = 0;",
  });
  const report: unknown = JSON.parse(await run([...preview, "--json"], 1));
  if (!validPreview(report)) throw Error(ajv.errorsText(validPreview.errors));
  expect(report.roadmap.steps[0]).toMatchObject({ kind: "boundary", advisory: false });
  expect(report.obligations).toContainEqual(
    expect.objectContaining({
      clause: "universal@1#module-dag",
      outcome: "violated",
    }),
  );
});

test("reshape nominates examples only for production inside the effective scope", async () => {
  const scope = '["src/**", "!src/private/**"]';
  const policy =
    "---\nid: app\nkind: package\nowner: team\ngoverns: " + scope + "\n---\n## Shape {#api}";
  const contract = ".contracts/app/CONTRACT.md";
  for (const name of ["private", "public"]) {
    const run = fixture({
      [contract]: policy,
      ["src/" + name + "/app.ts"]: "export const app = 1;",
    });
    const report: unknown = JSON.parse(await run([...preview, "--json"]));
    if (!validPreview(report)) throw Error(ajv.errorsText(validPreview.errors));
    const nomination = report.roadmap.steps.some(
      (s) => s.subject === contract && s.kind === "example",
    );
    expect(nomination).toBe(name === "public");
  }
});

const config = 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"';
const sizePolicy = {
  "tenet.toml": config,
  ".contracts/size/CONTRACT.md":
    '---\nid: size\nowner: app\nkind: package\ngoverns: ["*.js"]\n---\n## Size {#limits}',
};

test("sync supplies the decision digest and keeps an active lock out of migration advice", async () => {
  const run = fixture({
    ...sizePolicy,
    ".tenet.lock": "assets",
    "app.js": "// work\n".repeat(325),
  });
  const args = ["sync", "--dry-run"];
  const data: unknown = JSON.parse(await run([...args, "--json"]));
  if (!validSync(data) || !data.adoption) throw Error("Missing preview");
  const { from, authority } = data.adoption;
  expect(data.adoption).toMatchObject({ count: 1, subjects: [], authority: "size#limits" });
  expect(data.asset_locks).toEqual([".tenet.lock"]);
  expect(data.legacy).toBeUndefined();
  const decision = {
    id: "adopt",
    reason: "Keep shrinking",
    owner: "app",
    from,
    authority,
    seed: "a".repeat(40),
    rules: ["universal@1#file-ceiling"],
  };
  const document = { decisions: [], ceiling_ratchet: decision };
  writeFileSync(join(roots[0] ?? "", ".contracts/decisions.yaml"), JSON.stringify(document));
  expect(JSON.parse(await run([...args, "--json"]))).toMatchObject({
    active_ratchet: { covered: 1, from, seed: decision.seed, subjects: [] },
  });
  expect(await run(args)).not.toMatch(/before recording|legacy Tenet/u);
});

function commitFixture() {
  const cwd = roots[0] ?? "";
  const git = ["git", "-c", "user.name=Test", "-c", "user.email=test@example.org"];
  for (const args of ["init -q", "add .", "commit --no-gpg-sign -qm base"])
    expect(Bun.spawnSync([...git, ...args.split(" ")], { cwd }).exitCode).toBe(0);
  return cwd;
}

test("one lost path groups owners and suggests only in-scope additions", async () => {
  const path = ".contracts/size/CONTRACT.md";
  const before = sizePolicy[path].replace("*.js", "pnpm-lock.yaml") + "\n## CI {#ci}";
  const run = fixture({ [path]: before, "pnpm-lock.yaml": "old" });
  const cwd = commitFixture();
  rmSync(join(cwd, "pnpm-lock.yaml"));
  writeFileSync(join(cwd, path), before.replace("pnpm-lock.yaml", "bun.lock"));
  writeFileSync(join(cwd, "bun.lock"), "new");
  writeFileSync(join(cwd, "outside.txt"), "unrelated");
  const data: unknown = JSON.parse(await run(["check", "--all", "--mechanical", "--json"], 1));
  if (!validPreview(data)) throw Error(ajv.errorsText(validPreview.errors));
  expect(data.findings).toMatchObject([{ path: "pnpm-lock.yaml" }]);
  const message = data.findings[0]?.message;
  for (const value of ["app", "size#ci", "size#limits", "bun.lock"])
    expect(message).toContain(value);
  expect(message).not.toContain("outside.txt");
  expect(data.complete).toBe(false);
});

test("roles approvals cover only the two reviewed classifications", async () => {
  const run = fixture({
    ...sizePolicy,
    "qualify.js": "function test() {\n" + "// work\n".repeat(320) + "}",
    "run.js": "// production\n".repeat(310),
  });
  const cwd = commitFixture();
  const roles = { test: ["qualify.js"] };
  writeFileSync(join(cwd, "tenet.toml"), config + '\n[roles]\ntest=["qualify.js"]');
  const check = async () => {
    const data: unknown = JSON.parse(await run(["check", "--all", "--mechanical", "--json"], 1));
    if (!validPreview(data)) throw Error(ajv.errorsText(validPreview.errors));
    expect(
      data.findings.filter((f) => f.path === "run.js" && f.clause.endsWith("file-ceiling")),
    ).toHaveLength(1);
    return data.findings.find((f) => f.clause.endsWith("policy-authority"));
  };
  const failure = await check();
  expect(failure?.message).toContain("qualify.js");
  expect(failure?.message).toContain("300-line file ceiling");
  expect(failure?.message).toContain("50-line function ceiling");
  expect(failure?.message).not.toContain("run.js");
  const record = {
    id: "test",
    reason: "Qualification",
    owner: "app",
    replaces: ["roles"],
    successor: ["roles"],
    from: fingerprint({}),
    to: fingerprint(roles),
  };
  for (const [entry, approved] of [
    [{ ...record, owner: "other" }, false],
    [{ ...record, to: fingerprint({}) }, false],
    [record, true],
  ] as const) {
    writeFileSync(join(cwd, ".contracts/decisions.yaml"), JSON.stringify({ decisions: [entry] }));
    expect((await check()) === undefined).toBe(approved);
  }
});
