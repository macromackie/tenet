import { Effect } from "effect";
import type { Project } from "../contracts/index.ts";
import type { Sealed } from "../evidence/index.ts";
import type { GuideError } from "./errors.ts";
import { guideStatus } from "./placement.ts";
import { migration, summarize } from "./repository.ts";
import { encode, Status } from "./validate.ts";

export { type GuideError, GuideReadError, GuideValidationError } from "./errors.ts";
export { migration };
export { prioritizeEdits } from "./footprint.ts";
export { buildRoadmap, localStep } from "./roadmap.ts";
export {
  Advisory,
  type Placement,
  Roadmap,
  RoadmapStep,
  Status,
  Summary,
  validateRoadmap,
  validateStatus,
} from "./validate.ts";

export const status = Effect.fn("tenet.guide.status")(function* (
  project: Project,
  path: string | null,
  last: Sealed | null,
): Effect.fn.Return<Status, GuideError> {
  const header: Pick<Status, "schema" | "snapshot"> = {
    schema: "tenet.status/2",
    snapshot: project.head.snapshot.id,
  };
  if (path !== null) {
    const placement = yield* guideStatus(project, path, last);
    return yield* encode(Status, { ...header, ...placement });
  }
  return yield* encode(Status, {
    ...header,
    mode: "repository",
    repository: yield* summarize(project.head, last),
  });
});
