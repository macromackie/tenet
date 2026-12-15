import * as C from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import * as sandbox from "../sandbox/index.ts";
import { Effect } from "effect";

import type { Job } from "./index.ts";
import { pathDigest } from "./paths.ts";
import { query, type Target } from "./targets.ts";

type Mounted = sandbox.Command["files"][number];

type Snapshot = C.View["snapshot"];
const checked = new WeakMap<Snapshot, Map<K.Digest, Snapshot>>();

const executionSnapshot = Effect.fnUntraced(function* ({ view, checker, tool }: Target) {
  const code = view.snapshot;
  if (tool === "tsc") {
    const generated = yield* view.runtime.run(code.generated, ".");
    if (generated.value.length) return C.compilerProjection(code);
  }
  if (!checker) return code;
  const { snapshot, provenance } = checker;
  const id = K.fingerprint({ code: code.id, checker: provenance });
  const views = checked.getOrInsertComputed(code, () => new Map());
  return views.getOrInsertComputed(id, () => {
    const hashes = new Set(provenance.inputs.map(({ entry }) => entry.hash));
    return {
      ...code,
      id,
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
  });
});

export const mount = Effect.fnUntraced(function* (
  read: K.Reader,
  target: Target,
  snapshot: Snapshot,
) {
  const files: Mounted[] = [];
  for (const path of target.invocation.files) {
    const entry = target.checker?.entries.get(path) ?? (yield* read.get(snapshot.file, path));
    if (entry) files.push({ path, entry });
  }
  return files;
});

export const prepare = Effect.fnUntraced(function* (job: Job, target: Target) {
  const { view, invocation } = target;
  const {
    limits,
    project: { root: projectRoot },
  } = job;
  const { argv, cwd, files } = invocation;
  const snapshot = yield* executionSnapshot(target);
  const projected = target.tool === "tsc" && snapshot !== view.snapshot;
  const manifest = yield* query(
    view,
    "manifest",
    { files: pathDigest(files), projected, checker: invocation.checker ?? null },
    {
      kind: "input",
      evaluate: (read) => mount(read, target, snapshot),
      output: (raw) =>
        sandbox
          .validateManifest(snapshot, raw)
          .pipe(
            Effect.mapError((cause) => new K.QueryInvalidError({ message: cause.message, cause })),
          ),
    },
  );
  const command = { argv, cwd, files: manifest.value, limits, projectRoot };
  const sandboxService = yield* sandbox.SandboxService;
  const prepared = yield* sandboxService.prepare(snapshot, command);
  return { prepared, inputs: [manifest.root], digest: manifest.root.hash };
});
