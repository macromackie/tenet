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
import { errorDocument, report } from "./schemas.ts";
import { command, examples, type Invocation } from "./examples.ts";

const core = resolve(import.meta.dir, "../../../core");
const binary = join(core, "bin/tenet");
const release = Schema.fromJsonString(Schema.Struct({ version: Schema.NonEmptyString }));

function tree(cwd: string, effect: Invocation["effect"]) {
  return attempt("Inspect example files", () => {
    const files = new Map<string, string>();
    for (const path of readdirSync(cwd, { recursive: true, encoding: "utf8" })) {
      const [root] = path.split("/", 1);
      if (root === ".tenet" && effect === "history") continue;
      // History lookups may refresh the index. Compare the original archives byte for byte.
      if (path.startsWith(".tenet/v2/index.sqlite")) continue;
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
  let interrupted = false;
  const decoder = new TextDecoder();
  while (true) {
    const part = yield* read;
    if (part.done) break;
    progress += decoder.decode(part.value, { stream: true });
    if (!interrupted && /^R\d+  .* · \d+ rows$/mu.test(progress)) {
      yield* attempt("Interrupt tenet", () => child.kill("SIGINT"));
      interrupted = true;
    }
  }
  yield* expectThat(interrupted, "Expected active verification");
  return progress + decoder.decode();
});

type Environment = { cwd: string; env: Record<string, string> };

const execute = Effect.fn("tenet.web.execute")(function* (project: Environment, call: Invocation) {
  const child = yield* Effect.acquireRelease(
    attempt("Start tenet (run mise run build first)", () =>
      Bun.spawn([binary, ...call.argv], {
        ...project,
        stdin: "ignore",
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
  const json = call.argv.includes("--json");
  if (code === 3) {
    if (json) {
      const error = yield* errorDocument(stdout);
      yield* expectThat(error.exit === code, "Error report disagrees with exit");
    } else
      yield* expectThat(!stdout && stderr.trim().length > 0, command(call) + " omitted the error");
    return;
  }
  if (call.effect === "history") {
    yield* expectThat(Bun.stripANSI(stderr) === stderr, "Terminal controls in piped progress");
    if (!json) yield* expectThat(stderr.startsWith("Tenet · discovering"), "Missing discovery");
  } else yield* expectThat(!stderr, command(call) + " wrote to stderr");
});

const git = Effect.fnUntraced(function* (project: Environment, ...args: string[]) {
  const child = yield* attempt("Run git " + args[0], () =>
    Bun.spawnSync(["git", ...args], project),
  );
  if (child.exitCode !== 0)
    return yield* new WebBuildError({ message: child.stderr.toString() || "git failed" });
  return child.stdout.toString().trimEnd();
});

const saved = Effect.fn("tenet.web.saved")(function* (cwd: string, run: string) {
  const dir = join(cwd, ".tenet/v2/runs");
  const ids = yield* attempt("List saved runs", () => readdirSync(dir));
  for (const id of ids) {
    const bytes = yield* attempt("Read report", () =>
      readFileSync(join(dir, id, "report.json"), "utf8"),
    );
    const result = yield* report(bytes);
    if (result.run === run && result.id === id) return result;
  }
  return yield* new WebBuildError({ message: "No saved report for " + run });
});

function candidate(project: Environment) {
  const { cwd } = project;
  const executed = new Set<string>();
  const run = Effect.fn("tenet.web.run")(function* (call: Invocation) {
    const before = yield* tree(cwd, call.effect);
    const result = yield* execute(project, call);
    const after = yield* tree(cwd, call.effect);
    yield* expectThat(isDeepStrictEqual(before, after), command(call) + " changed files");
    const { code, stdout, stderr } = result;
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
    executed,
    run,
    git: (...args: string[]) => git(project, ...args),
    saved: (run: string) => saved(cwd, run),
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
    GIT_CEILING_DIRECTORIES: root,
    GIT_AUTHOR_NAME: "Mailer",
    GIT_AUTHOR_EMAIL: "mail@example.invalid",
    GIT_COMMITTER_NAME: "Mailer",
    GIT_COMMITTER_EMAIL: "mail@example.invalid",
  };
  yield* attempt("Initialize example", () => {
    for (const path of [cwd, env.HOME, env.TMPDIR]) mkdirSync(path);
  });
  const project = candidate({ cwd, env });
  yield* project.git("init", "--quiet", "--template=", "-b", "main");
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
