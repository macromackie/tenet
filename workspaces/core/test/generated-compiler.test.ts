import { expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { main } from "../src/cli/index.ts";
import { ReportBytes } from "../src/evidence/index.ts";

function installCompiler(root: string) {
  const compiler = dirname(require.resolve("typescript/package.json"));
  const modules = join(root, "node_modules");
  fs.mkdirSync(join(modules, ".bin"), { recursive: true });
  fs.cpSync(compiler, join(modules, "typescript"), { recursive: true, dereference: true });
  const platform = "@typescript/typescript-" + process.platform + "-" + process.arch;
  fs.cpSync(join(compiler, "..", platform), join(modules, platform), {
    recursive: true,
    dereference: true,
  });
  fs.symlinkSync("../typescript/bin/tsc", join(modules, ".bin/tsc"));
}

test("tsc reads a declared ignored source from disk and invalidates a changed input", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "tenet-generated-")));
  const write = (file: string, text: string) => fs.writeFileSync(join(root, file), text);
  const check = async (expected: 0 | 1) => {
    let out = "";
    const io = { cwd: () => root, out: (s: string) => (out += s), err: () => {} };
    const args = ["check", "--all", "--mechanical", "--clause", "typescript@1#tsc", "--json"];
    const exit = await Effect.runPromise(main(args, "test", io));
    expect(exit, out.slice(0, 2000)).toBe(expected);
    return Schema.decodeSync(ReportBytes)(out);
  };
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    write(".gitignore", "node_modules/\nrouteTree.gen.ts\n.tenet/\n");
    write(
      "tenet.toml",
      'version=1\n[pack]\nuse=["typescript@1"]\n[policy]\nprofile="strict"\n[roles]\ngenerated=["routeTree.gen.ts"]',
    );
    write("package.json", '{"type":"module"}');
    write("tsconfig.json", '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler"}}');
    write("router.ts", 'import { tree } from "./routeTree.gen"; export const url: string = tree;');
    installCompiler(root);
    expect((await check(1)).findings[0]?.message).toContain("routeTree.gen");
    write("routeTree.gen.ts", 'export const tree = "/";');
    expect((await check(0)).coverage.holds).toBe(1);
    expect((await check(0)).coverage.reused).toBe(1);
    write("routeTree.gen.ts", "export const tree = 123;");
    expect((await check(1)).coverage.reused).toBe(0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}, 30000);

test("invalid clause syntax is explained before project capture", async () => {
  const root = fs.mkdtempSync(join(tmpdir(), "tenet-invalid-"));
  try {
    fs.writeFileSync(join(root, "tenet.toml"), "invalid config");
    let out = "";
    const io = { cwd: () => root, out: (s: string) => (out += s), err: () => {} };
    const args = ["check", "--clause", "bad-token", "--json"];
    expect(await Effect.runPromise(main(args, "test", io))).toBe(3);
    expect(JSON.parse(out)).toMatchObject({ schema: "tenet.error/1" });
    expect(out).toContain("bad-token");
    expect(out).toContain("universal@1#file-ceiling");
    expect(fs.existsSync(join(root, ".tenet"))).toBe(false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
