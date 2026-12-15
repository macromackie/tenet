import { Effect } from "effect";
import { overlay } from "../snapshot/index.ts";
import { contractsError, invalid } from "./errors.ts";
import type { Project } from "./index.ts";
import { owners } from "./project.ts";

export const placement = Effect.fn("tenet.contracts.placement")(function* (
  project: Project,
  path: string,
) {
  const { head, base, changes } = project;
  const file = yield* head.snapshot.file.input(path);
  if (
    (yield* head.runtime.run(head.snapshot.exists, file)).value ||
    (yield* head.runtime.run(head.snapshot.projectedFile, file)).value
  )
    return { view: head, hypothetical: false };
  const open = owners.get(project);
  if (!open) return yield* invalid("Expected a project from openProject");
  const revision = yield* overlay({ base: base.snapshot, head: head.snapshot, changes }, [
    { path: file, text: "" },
  ]);
  const view = yield* open(revision.head);
  return { view, hypothetical: true };
}, Effect.mapError(contractsError));
