import { afterAll, beforeAll, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import ask from "../schemas/ask.schema.json";
import check from "../schemas/check.schema.json";
import sync from "../schemas/sync.schema.json";
import error from "../schemas/error.schema.json";
import status from "../schemas/status.schema.json";
import { commands } from "../src/cli/index.ts";

const validator = new Ajv2020({ strict: true });
for (const schema of [check, status, ask, sync, error]) {
  test(`${schema.properties.schema.enum[0]} compiles as strict JSON Schema 2020-12`, () => {
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    const validate = validator.compile(schema);
    expect(validate({ schema: schema.properties.schema.enum[0] })).toBe(false);
  });
}

const core = join(import.meta.dir, "..");
const binary = join(core, "bin/tenet");
const root = mkdtempSync(join(tmpdir(), "tenet-standalone-"));
const installed = join(root, "tenet");

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeAll(() => {
  const built = statSync(binary, { throwIfNoEntry: false })?.mtimeMs;
  const sources = new Bun.Glob("src/**/*").scanSync({ cwd: core, onlyFiles: false });
  const inputs = ["build.ts", "package.json", "../../bun.lock", "../../mise.toml", ...sources];
  if (!built || inputs.some((path) => statSync(join(core, path)).mtimeMs > built)) {
    if (process.env.TENET_RELEASE_RECORD) throw new Error("Missing or stale release binary");
    const build = Bun.spawnSync([process.execPath, "run", "build"], { cwd: core });
    expect(build.exitCode, build.stderr.toString()).toBe(0);
  }
  copyFileSync(binary, installed);
}, 30_000);

test("standalone version and help work with an empty PATH and leave HOME untouched", () => {
  const before = readdirSync(root);
  const run = standaloneCommand(root);
  expect(run(0, "--version").trim()).toBe(version);
  expect(run(0, "--help")).toContain("tenet");
  expect(readdirSync(root)).toEqual(before);
}, 30_000);

function standaloneCommand(cwd: string, extraEnv: Record<string, string> = {}) {
  return (expected: number, ...args: string[]) => {
    const child = Bun.spawnSync([installed, ...args], {
      cwd,
      env: { PATH: "", HOME: cwd, ...extraEnv },
      timeout: 15_000,
    });
    expect(child.exitCode, child.stderr.toString()).toBe(expected);
    return child.stdout.toString();
  };
}

test("check and ask require OpenRouter and positive limits before opening a repository", () => {
  const before = readdirSync(root);
  const run = standaloneCommand(root);
  for (const args of [
    ["check"],
    ["check", "--all", "--fresh"],
    ["ask", "R1"],
    ["ask", "R1", "Why?"],
  ]) {
    const result = JSON.parse(run(3, ...args, "--json"));
    expect(validator.validate(error, result)).toBeTrue();
    expect(result).toMatchObject({
      exit: 3,
      message: `OPENROUTER_API_KEY is required to run tenet ${args[0]}. Set OPENROUTER_API_KEY (for example via nexus tokens exec) before running tenet ${args[0]}.`,
    });
  }
  for (const limit of ["TENET_MAX_TOKENS", "TENET_MAX_USD", "TENET_MAX_WALL_MS"] as const) {
    const capped = standaloneCommand(root, { OPENROUTER_API_KEY: "present", [limit]: "0" });
    for (const args of [["check"], ["ask", "R1"]]) {
      const result = JSON.parse(capped(3, ...args, "--json"));
      expect(validator.validate(error, result)).toBeTrue();
      expect(result).toMatchObject({
        exit: 3,
        message: `Expected a positive limit for ${limit} (Tenet requires live LLM review)`,
      });
    }
  }
  expect(readdirSync(root)).toEqual(before);
});

test("command help needs neither a repository nor a command argument", () => {
  const run = standaloneCommand(root);
  const before = readdirSync(root);
  for (const spec of commands) {
    const full = run(0, spec.name, "--help");
    expect(run(0, spec.name, "-h")).toEqual(full);
    expect(full).toContain("tenet " + spec.name);
    for (const option of spec.options) expect(full).toContain(option.name);
  }
  expect(run(3, "unknown", "--help")).toBe("");
  expect(readdirSync(root)).toEqual(before);
});
