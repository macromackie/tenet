import { expect } from "bun:test";
import { unlinkSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { manifest, type Project } from "./isolation.ts";

function policy(write: Project["write"]) {
  write(".prettierrc", "{}\n");
  write(
    ".contracts/mail/CONTRACT.md",
    [
      "---",
      "id: mail",
      "kind: package",
      "owner: mail",
      'governs: ["src/**"]',
      "---",
      "## Keep mail delivery local. {#local}",
      "",
    ].join("\n"),
  );
}

export function adoption({ cwd, run, write }: Project) {
  policy(write);
  const initial = manifest(cwd);
  const directory = () => lstatSync(cwd, { bigint: true }).ctimeNs;
  const before = directory();
  const preview = () => run(1, "sync", "--dry-run", "--json").stdout;
  const plan = preview();
  expect(manifest(cwd)).toEqual(initial);
  expect(preview()).toBe(plan);
  expect(manifest(cwd)).toEqual(initial);
  expect(directory()).toBe(before);
  const parsed: unknown = JSON.parse(plan);
  expect(parsed).toMatchObject({
    before: null,
    conflicts: [expect.stringContaining(".prettierrc")],
    selected: [expect.objectContaining({ id: "universal@1" })],
  });

  expect(JSON.parse(run(1, "sync", "--json").stdout)).toEqual({
    ...JSON.parse(plan),
    dryRun: false,
  });
  expect(manifest(cwd)).toEqual(initial);
  unlinkSync(join(cwd, ".prettierrc"));
  initial.delete(".prettierrc");
  expect(JSON.parse(run(0, "sync", "--json").stdout)).toMatchObject({ written: true });
  const config = readFileSync(join(cwd, "tenet.toml"), "utf8");
  expect(parsed).toMatchObject({ after: config });
  const adopted = manifest(cwd);
  const preserved = new Map(adopted);
  expect(preserved.delete("tenet.toml")).toBe(true);
  expect(preserved).toEqual(initial);
  const created = directory();
  run(0, "sync");
  expect(manifest(cwd)).toEqual(adopted);
  expect(directory()).toBe(created);

  write("src/providers/mail.ts", "export const retries = 2;\n");
  const ready = manifest(cwd);
  const start = directory();
  const result = JSON.parse(run(0, "status", "src/providers/mail.ts", "--json").stdout);
  expect(result.guide.hypothetical).toBe(false);
  expect(manifest(cwd)).toEqual(ready);
  expect(directory()).toBe(start);
  expect(ready.has(".tenet")).toBe(false);
}
