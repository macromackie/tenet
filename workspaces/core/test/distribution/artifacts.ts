import { fileURLToPath } from "node:url";
import { expect } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { release } from "node:os";
import { patchedDependencies, devDependencies } from "../../../../package.json";
import { dependencies, version } from "../../package.json";
import { standards } from "../../src/tools/index.ts";
import { binary, manifest, type Project } from "./isolation.ts";

const root = join(import.meta.dir, "../../../..");

function sha256(path: string) {
  return Bun.SHA256.hash(readFileSync(path), "hex");
}

export function identity(installed: string, { cwd, run, write }: Project) {
  const bytes = readFileSync(installed);
  const digest = sha256(binary);
  expect(Bun.SHA256.hash(bytes, "hex")).toBe(digest);
  for (const path of ["/Users/scott", "__reference", root, "/tmp/tenet-release."]) {
    expect(bytes.indexOf(path), `Executable embeds ${path}`).toBe(-1);
  }
  expect(run(0, "--version").stdout.trim()).toBe(version);
  expect(run(0, "--help").stdout).toContain("tenet");
  const status: unknown = JSON.parse(run(0, "status", "src/providers/mail.ts", "--json").stdout);
  expect(status).toMatchObject({ guide: { hypothetical: true, path: "src/providers/mail.ts" } });
  write("index.ts", "export const id = 1;");
  write(
    "tsconfig.json",
    JSON.stringify({ compilerOptions: { strict: true, noUncheckedIndexedAccess: true } }),
  );
  write("pyproject.toml", `[project]\nname="offline"\nversion="0.1.0"\n`);
  write("Cargo.toml", `[package]\nname="offline"\nversion="0.1.0"\n[lib]\npath="lib.rs"\n`);
  write("main.py", "value = 1\n");
  write("lib.rs", "pub const ID: u32 = 1;");
  const before = manifest(cwd);
  const plan: unknown = JSON.parse(run(0, "sync", "--dry-run", "--json").stdout);
  expect(standards.map(({ id }) => id).sort()).toEqual([
    "python@1",
    "rust@1",
    "typescript@1",
    "typescript@2",
    "universal@1",
    "universal@2",
    "universal@3",
  ]);
  expect(plan).toHaveProperty(
    "selected",
    standards.filter((p) => p.id.endsWith("@1")),
  );
  expect(manifest(cwd)).toEqual(before);
  return digest;
}

export function metadata(commit: string, hash: string) {
  expect(sha256(binary)).toBe(hash);
  const patches = Object.values(patchedDependencies);
  return {
    commit,
    version,
    target: process.platform + "-" + process.arch,
    osRelease: release(),
    bun: Bun.version,
    typescript: devDependencies.typescript,
    parser: dependencies["oxc-parser"],
    runtimeAssets: {
      durable: dependencies["@earendil-works/pi-durable"],
      codemode: dependencies["@earendil-works/pi-codemode"],
      telemetry: dependencies["@earendil-works/pi-telemetry"],
      quickjs: dependencies["quickjs-wasi"],
      worker: sha256(join(root, "workspaces/core/src/review/codemode-worker.ts")),
      implementation: sha256(
        fileURLToPath(import.meta.resolve("@earendil-works/pi-codemode/worker")),
      ),
      wasm: sha256(fileURLToPath(import.meta.resolve("quickjs-wasi/quickjs.wasm"))),
    },
    inputs: Object.fromEntries(
      ["bun.lock", "workspaces/core/build.ts", ...patches].map((path) => [
        path,
        sha256(join(root, path)),
      ]),
    ),
    build: {
      compile: true,
      bytecode: true,
      format: "esm",
      minify: true,
      autoloadDotenv: false,
      autoloadBunfig: false,
      webContainerFallback: false,
    },
    isolation: {
      smoke: process.env.TENET_RELEASE_SANDBOX === "1" ? "os" : "environment",
      latency: "environment",
      cancellation: "environment",
    },
    binary: { sha256: hash, bytes: statSync(binary).size },
    packs: standards.map(({ id, digest, rules }) => ({
      id,
      digest,
      nativeTools: rules.flatMap(({ tool }) => (tool === null ? [] : [tool])),
    })),
  };
}
