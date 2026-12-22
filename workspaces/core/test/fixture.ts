import { git as gitCommand } from "./tools/declared.ts";
import { test } from "bun:test";
import { Data, Effect, type Scope } from "effect";
import { lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";

export function commit(root: string) {
  gitCommand(root, "init", "-q");
  return commitFiles(root, "fixture");
}
function commitFiles(root: string, message: string) {
  gitCommand(root, "add", "-A");
  gitCommand(root, "commit", "--no-gpg-sign", "-qm", message);
  return gitCommand(root, "rev-parse", "HEAD");
}

export function functionBody(n: number) {
  return "export function run(){\n" + " // debt\n".repeat(n - 2) + "}\n";
}

export class FixtureError extends Data.TaggedError("FixtureError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

function io<A>(message: string, run: () => A) {
  return Effect.try({ try: run, catch: (cause) => new FixtureError({ message, cause }) });
}

function files(root: string) {
  return Effect.fn("fixture.write")(function* (path: string, body: string | Uint8Array) {
    const file = resolve(root, path);
    if (!file.startsWith(root + sep))
      return yield* new FixtureError({ message: "Outside fixture: " + path });
    const linked = yield* io("Inspect " + path, () => {
      for (let p = file; p !== root; p = dirname(p))
        if (lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) return true;
      return false;
    });
    if (linked) return yield* new FixtureError({ message: "Symlink in fixture path: " + path });
    yield* io("Write " + path, () => {
      put(file, body);
    });
  });
}

function commands(root: string) {
  const git = Effect.fn("fixture.git")(function* (...args: string[]) {
    return yield* io("Git " + args.join(" "), () => gitCommand(root, ...args));
  });
  const commit = (message = "fixture") => io("Commit fixture", () => commitFiles(root, message));
  return { git, commit };
}

export function directory() {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), "tenet-fixture-"));
  const cleanup = () => rmSync(root, { recursive: true, force: true });
  const write = (path: string, body: string | Uint8Array) => put(join(root, path), body);
  return { root, write, cleanup, [Symbol.dispose]: cleanup };
}

export const repository = Effect.fn("fixture.repository")(function* () {
  const { root } = yield* Effect.acquireRelease(io("Create fixture", directory), (dir) =>
    Effect.sync(dir.cleanup),
  );
  return { root, write: files(root), ...commands(root) };
});
export type Repository = Effect.Success<ReturnType<typeof repository>>;

type Body<A = void> = () => Effect.fn.Return<A, unknown, Scope.Scope>;
export function scoped<A>(body: Body<A>) {
  return Effect.runPromise(Effect.scoped(Effect.gen(body)));
}
export function effectTest(name: string, body: Body) {
  test.concurrent(name, () => scoped(body), 30000);
}

type Scenario = (repo: Repository) => Effect.fn.Return<void, unknown, Scope.Scope>;
export function scenario(name: string, run: Scenario) {
  test.concurrent(name, () =>
    scoped(function* () {
      yield* run(yield* repository());
    }),
  );
}
export function gitScenario(name: string, run: Scenario) {
  scenario(name, function* (repo) {
    yield* repo.git("init", "-q");
    yield* run(repo);
  });
}

export function write(root: string, path: string, body: string) {
  put(join(root, path), body, 0o755);
}
function put(file: string, body: string | Uint8Array, mode = 0o666) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body, { mode });
}
export const fixture = Effect.fnUntraced(function* (files: Record<string, string>) {
  const { root } = yield* repository();
  for (const [path, body] of Object.entries(files)) write(root, path, body);
  return root;
});
export const committed = Effect.fnUntraced(function* (files: Record<string, string>) {
  const root = yield* fixture(files);
  commit(root);
  return root;
});
