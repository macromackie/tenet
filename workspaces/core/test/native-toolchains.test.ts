import { afterEach, beforeEach, expect, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { Deferred, Effect, Fiber, Tracer } from "effect";
import { captureHead } from "../src/snapshot/index.ts";
import * as S from "../src/sandbox/index.ts";
import { singleFlight } from "../src/sandbox/cache.ts";
import { search } from "../src/sandbox/tools.ts";

const limits = {
  ms: 5000,
  bytes: 8192,
  memory: 512 * 1024 ** 2,
  processes: 32,
  scratch: 1024 ** 2,
};
const core = "workspaces/core";
let root: string;
let env: NodeJS.ProcessEnv;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "tenet-native-")));
  env = { ...process.env };
});
afterEach(() => {
  for (const name of ["PATH", "NODE_OPTIONS", "TENET_SECRET", "RUSTUP_HOME", "RUSTUP_TOOLCHAIN"]) {
    if (env[name] === undefined) delete process.env[name];
    else process.env[name] = env[name];
  }
  fs.rmSync(root, { force: true, recursive: true });
});

function write(path: string, text: string) {
  const file = join(root, path);
  fs.mkdirSync(dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode: 0o755 });
  return file;
}

function pnpm(dir = core) {
  write(dir + "/package.json", '{"devDependencies":{"typescript":"1","oxlint":"1","oxfmt":"1"}}');
  write(dir + "/pnpm-lock.yaml", "lockfileVersion: '9.0'");
  write(dir + "/pnpm-workspace.yaml", "packages: ['packages/*']");
  const modules = dir + "/node_modules";
  const pkg = ".pnpm/typescript@1/node_modules/typescript";
  write(
    modules + "/" + pkg + "/cli.js",
    `
    if (process.env.TENET_SECRET || process.env.NODE_OPTIONS || process.versions.bun) process.exit(9);
    console.log(process.execPath, process.env.PATH, process.env.HOME, process.argv[2]);`,
  );
  fs.symlinkSync(pkg, join(root, modules, "typescript"));
  for (const tool of ["tsc", "oxlint", "oxfmt"]) {
    write(
      modules + "/.bin/" + tool,
      `#!/bin/sh
basedir=$(dirname "$0")
if [ -x "$basedir/node" ]; then
  exec "$basedir/node" "$basedir/../typescript/cli.js" "$@"
else
  exec node "$basedir/../typescript/cli.js" "$@"
fi
`,
    );
  }
}

function command(cwd = ".", name = "tsc"): S.Command {
  return { projectRoot: root, argv: [name, "--check"], cwd, files: [], limits };
}

function sandbox(name: string, body: () => Effect.fn.Return<void, unknown, S.SandboxService>) {
  test(
    name,
    () =>
      Effect.runPromise(
        Effect.gen(body).pipe(
          Effect.provide(S.SandboxLive),
          Effect.catchIf(
            (e): e is S.SandboxUnavailableError => e instanceof S.SandboxUnavailableError,
            (error) => {
              expect(error.message).toMatch(
                /not permitted|EPERM|missing \/usr\/bin|namespace|permission denied/i,
              );
              return Effect.void;
            },
          ),
        ),
      ),
    30000,
  );
}

sandbox(
  "repository and .config jobs use the unique pinned workspace wrapper and a private Node PATH",
  function* () {
    pnpm();
    write(".config/tsconfig.json", "{}");
    write(core + "/packages/lib/package.json", '{"dependencies":{"typescript":"1"}}');
    write(core + "/packages/lib/node_modules/.bin/tsc", "#!/bin/sh\nexit 42");
    const node = yield* search("node");
    if (!node) throw new Error("Node required for native tests");
    write("shims/node", "#!/bin/sh\nexit 42");
    const outer = join(root, "activated");
    fs.mkdirSync(outer);
    process.env.PATH = join(root, "shims") + ":" + outer;
    process.env.NODE_OPTIONS = "--invalid";
    process.env.TENET_SECRET = "private";
    write(core + "/mise.toml", '[tools]\nnode=">=18"');
    const view = yield* captureHead(root);
    fs.symlinkSync(node.entry, join(outer, "node"));
    const service = yield* S.SandboxService;
    for (const name of ["tsc", "oxlint", "oxfmt"]) {
      const ready = yield* service.prepare(view, command(name === "tsc" ? ".config" : ".", name));
      const out = yield* ready.run();
      expect(out.code, out.stderr).toBe(0);
      expect(out.stdout).toStartWith(node.entry + " ");
      expect(out.stdout).toContain("/bin:/usr/bin:/bin ");
      expect(out.stdout).toContain("/scratch --check");
      expect(out.stdout).not.toContain(outer);
    }
  },
);

sandbox(
  "ambiguous workspace tools never fall through to the host and closer owners take priority",
  function* () {
    pnpm();
    pnpm("another");
    const service = yield* S.SandboxService;
    const view = yield* captureHead(root);
    const error = yield* Effect.flip(service.prepare(view, command()));
    expect(error).toBeInstanceOf(S.AmbiguousToolError);
    expect(error.message).toContain(core);
    expect(error.message).toContain("another");
    const ready = yield* service.prepare(view, command(core + "/packages/member"));
    expect((yield* ready.run()).code).toBe(0);
  },
);

sandbox(
  "a missing Node interpreter and a missing local installation are different gaps",
  function* () {
    pnpm();
    const service = yield* S.SandboxService;
    process.env.PATH = join(root, "shims");
    const view = yield* captureHead(root);
    expect(yield* Effect.flip(service.prepare(view, command()))).toBeInstanceOf(
      S.MissingRuntimeError,
    );
    fs.unlinkSync(join(root, core, "node_modules/.bin/tsc"));
    expect(yield* Effect.flip(service.prepare(yield* captureHead(root), command()))).toBeInstanceOf(
      S.MissingToolError,
    );
  },
);

sandbox(
  "60 concurrent jobs share resolution, installation, probe and inputs across prepare and run",
  function* () {
    pnpm();
    const counts = new Map<string, number>();
    const tracer = Tracer.make({
      span(options) {
        counts.set(options.name, (counts.get(options.name) ?? 0) + 1);
        return Tracer.nativeTracer.span(options);
      },
    });
    const service = yield* S.SandboxService;
    const view = yield* captureHead(root);
    const jobs = Array.from(Array(60).keys(), (i) => command(core + "/packages/p" + i));
    const prepare = Effect.forEach(jobs, (cmd) => service.prepare(view, cmd), {
      concurrency: 60,
    }).pipe(Effect.withTracer(tracer));
    const ready = yield* prepare;
    expect((yield* prepare).map((p) => p.identity)).toEqual(ready.map((p) => p.identity));
    expect(new Set(ready.map((p) => p.identity)).size).toBe(60);
    expect(counts.has("tenet.sandbox.materialize")).toBe(false);
    expect(counts.has("tenet.sandbox.probe")).toBe(false);
    const pair = yield* Effect.forEach(ready.slice(0, 2), (p) => p.run(), { concurrency: 2 }).pipe(
      Effect.withTracer(tracer),
    );
    expect(pair[0]?.stdout).not.toBe(pair[1]?.stdout);
    for (const step of ["resolve", "fingerprint", "probe", "materialize"])
      expect(counts.get("tenet.sandbox." + step), step).toBe(1);
    write(core + "/node_modules/added.d.ts", "export {}");
    expect(yield* Effect.flip(prepare)).toBeInstanceOf(S.ChangedIdentityError);
  },
);

sandbox(
  "a dependency edit invalidates a prepared run and changes the next identity even with a lock",
  function* () {
    pnpm();
    const service = yield* S.SandboxService;
    const acquire = () =>
      Effect.flatMap(captureHead(root), (view) => service.prepare(view, command()));
    const before = yield* acquire();
    write("node_modules/.vite/vitest/results.json", "{}");
    expect((yield* acquire()).identity).toBe(before.identity);
    expect((yield* before.run()).code).toBe(0);
    const identities = new Set([before.identity]);
    write(core + "/node_modules/added.d.ts", "export {}");
    expect(yield* Effect.flip(before.run())).toBeInstanceOf(S.ChangedIdentityError);
    identities.add((yield* acquire()).identity);
    write(core + "/node_modules/added.d.ts", "export const x: string;");
    identities.add((yield* acquire()).identity);
    write(core + "/pnpm-lock.yaml", "changed");
    identities.add((yield* acquire()).identity);
    fs.appendFileSync(join(root, core, "node_modules/.bin/tsc"), "\n");
    identities.add((yield* acquire()).identity);
    expect(identities.size).toBe(5);
  },
);

sandbox("nested dependency symlinks cannot expose host files", function* () {
  pnpm();
  fs.symlinkSync("/etc/passwd", join(root, core, "node_modules/escape"));
  const service = yield* S.SandboxService;
  const failed = yield* Effect.flip(service.prepare(yield* captureHead(root), command()));
  expect(failed.message).toContain("outside project");
});

test("cancellation evicts interrupted acquisition and a live waiter can complete", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const cache = singleFlight<number>();
        const entered = yield* Deferred.make<void>();
        const first = yield* Effect.forkScoped(
          cache("same", Effect.andThen(Deferred.succeed(entered, undefined), Effect.never)),
        );
        yield* Deferred.await(entered);
        const next = yield* Effect.forkScoped(cache("same", Effect.succeed(2)));
        yield* Fiber.interrupt(first);
        expect(yield* Fiber.join(next)).toBe(2);
        expect(yield* cache("same", Effect.succeed(3))).toBe(2);
      }),
    ),
  ));

sandbox(
  "a rustup proxy selects installed binaries without launching rustup as cargo",
  function* () {
    const rustup = write("bin/rustup", "#!/bin/sh\nexit 90");
    fs.symlinkSync("rustup", join(dirname(rustup), "cargo"));
    process.env.PATH = join(root, "bin");
    process.env.RUSTUP_HOME = join(root, "rust");
    delete process.env.RUSTUP_TOOLCHAIN;
    write("rust/settings.toml", 'default_toolchain="stable"');
    for (const name of ["rustc", "cargo"])
      write("rust/toolchains/stable/bin/" + name, '#!/bin/sh\nbasename "$0"');
    const service = yield* S.SandboxService;
    const ready = yield* service.prepare(yield* captureHead(root), command(".", "cargo"));
    expect((yield* ready.run()).stdout.trim()).toBe("cargo");
  },
);

sandbox("native processes cannot use host networking", function* () {
  const service = yield* S.SandboxService;
  const script = `
    if(process.platform==="darwin") {
      const server=require("node:net").createServer();
      server.on("error",e=>console.log(e.code));
      server.listen(0,"127.0.0.1",()=>{console.log("listening");server.close();});
    } else {
      const interfaces=Object.values(require("node:os").networkInterfaces()).flat();
      console.log(interfaces.every(address=>address.internal)?"private":"host");
    }
  `;
  const ready = yield* service.prepare(yield* captureHead(root), {
    ...command(),
    argv: ["node", "-e", script],
  });
  const out = yield* ready.run();
  expect(out.code, out.stderr).toBe(0);
  expect(out.stdout.trim()).toMatch(
    process.platform === "darwin" ? /^(EPERM|EACCES)$/u : /^private$/u,
  );
});

sandbox("an installed launcher that cannot start fails its isolated preflight", function* () {
  pnpm();
  write(core + "/node_modules/.bin/tsc", "#!/bin/sh\necho 'exec: node: not found' >&2\nexit 127\n");
  const service = yield* S.SandboxService;
  const view = yield* captureHead(root);
  const failures = yield* Effect.forEach(
    [".", ".config"],
    (cwd) =>
      Effect.flatMap(service.prepare(view, command(cwd)), (ready) => Effect.flip(ready.run())),
    { concurrency: 2 },
  );
  expect(failures[0]).toMatchObject({ _tag: "LaunchFailedError", code: 127 });
  expect(failures[0]).toBe(failures[1]);
});
