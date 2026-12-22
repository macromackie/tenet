import { Effect, Schema as S } from "effect";
import type { Project } from "../../contracts/index.ts";
import { type PackageNode, packageOwner } from "../../graph/index.ts";
import type { ChangeWindow } from "../../snapshot/index.ts";
import { Campaign, campaigns, type Candidate } from "./campaigns.ts";
import { CriterionId } from "./assessment.ts";
import { Location } from "../../tools/index.ts";
import { cochange, type runtimeCycles } from "./cochange.ts";
import { start, signal } from "./hotspots.ts";
import { collectInventory, type Candidates } from "./candidate-inventory.ts";

const Profile = S.Struct({ role: S.String, owner: S.String, size: S.Natural });
const AuditSubject = S.Struct({
  criterion: CriterionId,
  subject: S.NonEmptyString,
  facts: S.Array(S.String),
  counterevidence: S.Array(S.String),
  locations: S.Array(Location),
  profile: S.optionalKey(Profile),
});
const Ranking = S.Struct({
  candidateCount: S.Natural,
  ranked: S.Array(Campaign),
  top: S.Array(Campaign).check(S.isMaxLength(5)),
  subjects: S.Array(AuditSubject),
  gaps: S.Array(S.String).check(S.isMaxLength(10)),
}).check(S.makeFilter((r) => r.candidateCount === r.ranked.length));

export const opportunities = Effect.fn("tenet.check.opportunities")(function* (
  project: Project,
  history: ChangeWindow,
) {
  const compute = collectInventory(project).pipe(
    Effect.map((candidates) => rank(candidates, history)),
  );
  if (!project.analysis || history.partial) return yield* compute;
  const result = yield* project.analysis(["opportunities", history.digest], Ranking, compute);
  return { ...result, gaps: [...result.gaps] };
});

function rank({ inventory, packages, cycles, cohesion }: Candidates, history: ChangeWindow) {
  const changes = cochange(history, inventory.files);
  for (const risk of changes.risks)
    if (risk.exports && risk.fanIn + risk.fanOut >= 2)
      inventory.control(
        "extension-locality",
        risk.path,
        [start(risk.path)],
        ["Source commits touching this path: " + risk.touches],
      );
  for (const cycle of cycles) inventory.candidates.push(runtimeCampaign(cycle, changes));
  const ranked = campaigns(cohesion, changes, inventory.candidates);
  const gaps = [...inventory.gaps].slice(0, 10);
  const subjects = profilesFor(inventory, packages);
  return { ...ranked, subjects, gaps };
}

function runtimeCampaign(
  cycle: ReturnType<typeof runtimeCycles>[number],
  history: ReturnType<typeof cochange>,
): Candidate {
  const { members, edges, cut, consumers } = cycle;
  const subject = members.join(" ↔ ");
  const paths = new Set(edges.flatMap((e) => [e.location.path, e.target]));
  const touches = history.risks.filter((r) => paths.has(r.path)).reduce((n, r) => n + r.touches, 0);
  return {
    kind: "runtime-cycle",
    owner: JSON.stringify(members),
    cause: "runtime-cycle",
    subject,
    cycle,
    locations: [
      ...edges.map((e) => e.location),
      ...cycle.entryPoints.map(start),
      ...consumers.map(start),
    ],
    signals: [
      signal("folders", members.length),
      signal("runtime imports", edges.length),
      signal("external consumers", consumers.length),
      signal("recent touches", touches),
    ],
    invariant: "Sibling folders must admit a runtime dependency order.",
    recommendation: `Start with ${cut.location.path} → ${cut.target}. Move shared decisions into a leaf or lift orchestration above the folders.`,
    counterevidence: [
      "These folders may own a single invariant. Check whether they should share one boundary.",
    ],
    completion:
      "Dissolve the entire component without introducing another runtime cycle. Verify affected consumers and failure paths.",
    families: ["runtime", "dependency direction"],
    consequence: true,
    exposure: consumers.length,
    persistence: touches,
    severity: edges.length,
  };
}

function profilesFor(inventory: Candidates["inventory"], packages: readonly PackageNode[]) {
  const profiles = new Map<string, typeof Profile.Type>();
  for (const { path, lines, role } of inventory.files) {
    const owner = packageOwner(packages, path)?.root ?? ".";
    profiles.set(path, { role: role?.role ?? "unknown", size: lines, owner });
  }
  return inventory.subjects.map((s) => {
    const profile = profiles.get(s.locations[0]?.path ?? "");
    return profile ? { ...s, profile } : s;
  });
}
