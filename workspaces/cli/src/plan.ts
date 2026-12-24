import { type Contract, governed } from "./contracts.ts";
import { type Change, type Snapshot } from "./git.ts";
import type { Finding } from "./memory.ts";
import { CHECK, digest, EARLIER, parts, REVIEW } from "./question.ts";
import type { Task } from "./review.ts";
import { ANSWERS, type ModelChoice, MODELS } from "./reviewer.ts";

export type ReviewPlan = ReturnType<typeof plan>;

export const isUnder = (path: string, under: string) =>
  under === "" || path === under || path.startsWith(under + "/");

/** A path can provide evidence for any review. Only assigned paths can produce findings. */
export function plan(
  snapshot: Snapshot,
  contracts: Contract[],
  paths: string[],
  models: ModelChoice = MODELS,
) {
  const selected = (path: string) => !paths.length || paths.some((under) => isUnder(path, under));
  const changes = snapshot.changes.filter(({ path }) => selected(path));
  const rulesChanged = contracts.some((contract) => changes.some((change) => change.path === contract.path));
  const changed = new Set(changes.map((file) => file.path));
  const uncovered = new Set(changed);
  const sections = parts(snapshot, changes);
  // Both reviewers can inspect any file. The two Git trees cover all their reads, searches and hints.
  const context = digest(
    snapshot.from,
    snapshot.tree,
    changes,
    models,
    REVIEW,
    EARLIER,
    CHECK,
    ANSWERS,
    !!process.env.OPENROUTER_API_KEY,
  );
  const reviews = new Map<Contract, Task[]>();
  const owners = new Map<string, Set<string>>();
  for (const contract of contracts) {
    const files = governed(contract, changes);
    if (!files.length) continue;
    const owned = new Set(files.map((file) => file.path));
    owners.set(contract.id, owned);
    for (const path of owned) uncovered.delete(path);
    const tasks = sections.flatMap((part) =>
      shares(part.files.filter((file) => owned.has(file.path))).map((share) => ({
        contract,
        files: share,
        sections: part.sections,
        key: digest(context, contract.id, contract.text, share),
      })),
    );
    reviews.set(contract, tasks);
  }
  const includes = ({ contract, path }: Finding) => owners.get(contract)?.has(path) ?? false;
  return {
    snapshot,
    contracts,
    paths,
    changes,
    changed,
    reviews,
    uncovered,
    includes,
    selected,
    context,
    models,
    rulesChanged,
  };
}

/** Changed lines one reviewer goes through. With more, it stops after the first few problems. With fewer, a run costs more. */
const SHARE = 300;

function shares(files: Change[]): Change[][] {
  const result: Change[][] = [];
  let size = Number.POSITIVE_INFINITY;
  for (const file of files) {
    const own = file.added + file.removed;
    if (size + own > SHARE) {
      result.push([]);
      size = 0;
    }
    size += own;
    result.at(-1)?.push(file);
  }
  return result;
}
