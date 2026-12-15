import { statSync } from "node:fs";
import { join, posix } from "node:path";
import type * as C from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import * as sandbox from "../sandbox/index.ts";
import { Effect } from "effect";
import { checkError } from "./errors.ts";
import type { Job } from "./index.ts";
import { query, type Target } from "./targets.ts";

type Mounted = sandbox.Command["files"][number];

function executionSnapshot({ view, checker }: Target): C.View["snapshot"] {
  const code = view.snapshot;
  if (!checker) return code;
  const { snapshot, provenance } = checker;
  const hashes = new Set(provenance.inputs.map(({ entry }) => entry.hash));
  return {
    ...code,
    id: K.fingerprint({ code: code.id, checker: provenance }),
    file: {
      ...code.file,
      evaluate(read, path) {
        const source = checker.entries.has(path) ? snapshot : code;
        return source.file.evaluate(read, path);
      },
    },
    bytes(hash) {
      const source = hashes.has(hash) ? snapshot : code;
      return source.bytes(hash);
    },
  };
}

export const mount = Effect.fnUntraced(function* (read: K.Reader, target: Target) {
  const files: Mounted[] = [];
  for (const path of target.invocation.files) {
    const entry =
      target.checker?.entries.get(path) ?? (yield* read.get(target.view.snapshot.file, path));
    if (entry) files.push({ path, entry });
  }
  return files;
});

const decodeFiles = K.decodeSchema(sandbox.Command.fields.files);
const entries = Effect.fnUntraced(function* (raw: unknown, snapshot: C.View["snapshot"]) {
  const files: Mounted[] = [];
  for (const file of yield* decodeFiles(raw)) {
    const path = yield* snapshot.file.input(file.path);
    files.push({ path, entry: file.entry });
  }
  return files;
});

const dependencies = Effect.fnUntraced(function* (
  root: string,
  { argv, cwd, files }: C.Invocation,
) {
  if (!["oxlint", "oxfmt", "tsc"].includes(argv[0])) return [];
  const paths = new Set(["node_modules", posix.join(cwd, "node_modules")]);
  for (const file of files) {
    if (posix.basename(file) === "package.json")
      paths.add(posix.join(posix.dirname(file), "node_modules"));
  }
  const links = [];
  for (const path of paths) {
    const target = join(root, path);
    const directory = yield* Effect.try({
      try: () => statSync(target, { throwIfNoEntry: false })?.isDirectory(),
      catch: checkError,
    });
    if (directory) links.push({ path, target });
  }
  return links;
});

export const prepare = Effect.fnUntraced(function* (job: Job, target: Target) {
  const { view, invocation } = target;
  const {
    limits,
    project: { root: projectRoot },
  } = job;
  const { argv, cwd, files } = invocation;
  const manifest = yield* query(
    view,
    "manifest",
    { files, checker: invocation.checker ?? null },
    {
      kind: "input",
      evaluate: (read) => mount(read, target),
      output: (raw) => entries(raw, view.snapshot),
    },
  );
  const readOnlyLinks = yield* dependencies(projectRoot, invocation);
  const command = { argv, cwd, files: manifest.value, limits, projectRoot, readOnlyLinks };
  const sandboxService = yield* sandbox.SandboxService;
  return yield* sandboxService.prepare(executionSnapshot(target), command);
});
