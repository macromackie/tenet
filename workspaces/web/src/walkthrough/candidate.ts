import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Context, Effect, Layer, Schema } from "effect";
import { attempt, expectThat, failure, WebBuildError } from "../errors.ts";
import { errorDocument } from "./schemas.ts";
import { command, examples, type Invocation } from "./examples.ts";

const core = resolve(import.meta.dir, "../../../core");
const binary = join(core, "bin/tenet");
const release = Schema.fromJsonString(Schema.Struct({ version: Schema.NonEmptyString }));

function tree(cwd: string, effect: Invocation["effect"]) {
  return attempt("Inspect example files", () => {
    const files = new Map<string, string>();
    for (const path of readdirSync(cwd, { recursive: true, encoding: "utf8" })) {
      const [root] = path.split("/", 1);
      if (root === ".git" || (root === ".tenet" && effect === "history")) continue;
      if (effect === "adoption" && path === "tenet.toml") continue;
      const file = join(cwd, path);
      const stat = lstatSync(file);
      files.set(
        path,
        stat.isDirectory() ? "" : Bun.CryptoHasher.hash("sha256", readFileSync(file), "hex"),
      );
    }
    return files;
  });
}

function exited(child: Bun.Subprocess) {
  return Effect.tryPromise({ try: () => child.exited, catch: failure("Wait for tenet") });
}

const stop = Effect.fn("tenet.web.stop")(function* (child: Bun.Subprocess) {
  if (child.exitCode === null && child.signalCode === null) {
    yield* attempt("Stop tenet", () => child.kill("SIGKILL"));
  }
  yield* exited(child);
});

function output(stream: ReadableStream<Uint8Array>) {
  return Effect.tryPromise({
    try: () => Bun.readableStreamToText(stream),
    catch: failure("Read tenet output"),
  });
}

const interrupt = Effect.fn("tenet.web.interrupt")(function* (
  child: Bun.Subprocess<"ignore", "pipe", "pipe">,
) {
  const reader = yield* Effect.acquireRelease(
    attempt("Read progress", () => child.stderr.getReader()),
    (reader) => Effect.sync(() => reader.releaseLock()),
  );
  const read = Effect.tryPromise({ try: () => reader.read(), catch: failure("Read progress") });
  let progress = "";
  const decoder = new TextDecoder();
  while (!/Checking \d+ obligations/.test(progress)) {
    const part = yield* read;
    if (part.done) break;
    progress += decoder.decode(part.value, { stream: true });
  }
  yield* expectThat(/Checking \d+ obligations/.test(progress), "Expected active verification");
  yield* attempt("Interrupt tenet", () => child.kill("SIGINT"));
  while (!(yield* read).done) continue;
  return progress;
});

type Environment = { cwd: string; env: Record<string, string> };

const execute = Effect.fn("tenet.web.execute")(function* (
  project: Environment,
  call: Invocation,
  reference?: string,
) {
  const args = call.argv.map((arg) =>
    (arg === "$finding" || arg === "$run") && reference ? reference : arg,
  );
  const child = yield* Effect.acquireRelease(
    attempt("Start tenet (run mise run build first)", () =>
      Bun.spawn([binary, ...args], {
        ...project,
        stdin: call.stdin === undefined ? "ignore" : new Blob([call.stdin]),
        stdout: "pipe",
        stderr: "pipe",
        timeout: 15000,
      }),
    ),
    (proc) => stop(proc).pipe(Effect.orDie),
  );
  return yield* Effect.all(
    {
      code: exited(child),
      stdout: output(child.stdout),
      stderr: call.expectedExit === 130 ? interrupt(child) : output(child.stderr),
    },
    { concurrency: 3 },
  );
}, Effect.scoped);

const checkStreams = Effect.fnUntraced(function* (
  call: Invocation,
  code: number,
  stdout: string,
  stderr: string,
) {
  const { argv } = call;
  const format = argv.includes("--json") ? "json" : argv[argv.indexOf("--format") + 1];
  if (code === 3) {
    if (format === "json") yield* errorDocument(stdout);
    else yield* expectThat(stderr.trim().length > 0, command(call) + " omitted the error");
    return;
  }
  if (format === "json" && argv[0] === "check" && !argv.includes("--reshape")) {
    const progress =
      /^Preparing repository…\nChecking \d+ obligations…\n(?:Completed target .+\n)*Sealing verification results…\n$/u;
    yield* expectThat(
      progress.test(stderr),
      command(call) + " emitted unexpected progress: " + stderr,
    );
  } else if (format === "json" || format === "jsonl")
    yield* expectThat(stderr === "", command(call) + " wrote to stderr");
});

function candidate(project: Environment) {
  const { cwd } = project;
  const executed = new Set<string>();
  const capture = Effect.fn("tenet.web.capture")(function* (call: Invocation, reference?: string) {
    const before = yield* tree(cwd, call.effect);
    const result = yield* execute(project, call, reference);
    const after = yield* tree(cwd, call.effect);
    yield* expectThat(isDeepStrictEqual(before, after), command(call) + " changed files");
    return result;
  });
  const run = Effect.fn("tenet.web.run")(function* (call: Invocation, reference?: string) {
    const { code, stdout, stderr } = yield* capture(call, reference);
    const name = command(call);
    yield* expectThat(
      code === call.expectedExit,
      `${name} exited ${code}, expected ${call.expectedExit}\n${stderr}\n${stdout.slice(0, 500)}`,
    );
    yield* checkStreams(call, code, stdout, stderr);
    if (code !== 3) executed.add(name);
    return { stdout, stderr };
  });
  return {
    ...project,
    executed,
    run,
    capture,
    read: (path: string) => attempt("Read " + path, () => readFileSync(join(cwd, path), "utf8")),
    write: (path: string, source: string) =>
      attempt("Write " + path, () => {
        const file = join(cwd, path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, source + "\n");
      }),
    move: (from: string, to: string) =>
      attempt("Move " + from, () => renameSync(join(cwd, from), join(cwd, to))),
  };
}

export class Candidate extends Context.Service<Candidate, ReturnType<typeof candidate>>()(
  "tenet/web/Candidate",
) {}

const setup = Effect.fn("tenet.web.setup")(function* () {
  const root = yield* Effect.acquireRelease(
    attempt("Create example", () => mkdtempSync(join(tmpdir(), "tenet-docs-"))),
    (path) =>
      attempt("Remove example", () => rmSync(path, { recursive: true, force: true })).pipe(
        Effect.orDie,
      ),
  );
  const cwd = join(root, "repo");
  const env = {
    HOME: join(root, "home"),
    TMPDIR: join(root, "tmp"),
    PATH: "/usr/bin:/bin",
    GIT_CONFIG_NOSYSTEM: "1",
  };
  yield* attempt("Initialize example", () => {
    for (const path of [cwd, env.HOME, env.TMPDIR]) mkdirSync(path);
  });
  const project = candidate({ cwd, env });
  const source = yield* attempt("Read core package", () =>
    readFileSync(join(core, "package.json"), "utf8"),
  );
  const { version } = yield* Schema.decodeUnknownEffect(release)(source).pipe(
    Effect.mapError(failure("Core version")),
  );
  const actual = yield* project.run(examples.version);
  yield* expectThat(actual.stdout.trim() === version, "Candidate version differs from core");
  return project;
});

export function isolated<A>(program: Effect.Effect<A, WebBuildError, Candidate>) {
  return Effect.provide(program, Layer.effect(Candidate, setup()));
}
