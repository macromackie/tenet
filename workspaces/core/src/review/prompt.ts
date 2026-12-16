import "./markdown.d.ts";
import {
  createRegistry,
  defineExtension,
  type AgentChange,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import { Effect } from "effect";
import { reviewCodemode, frozenReviewer } from "./codemode.ts";
import { priorTools } from "./prior.ts";
import { compact, policy } from "./compaction.ts";
import { continuation, rootTurns } from "./continuation.ts";
import { fingerprint } from "../snapshot/index.ts";
import type { ReviewJob, Choice } from "../check/index.ts";
import { type ReviewOptions } from "./provider.ts";
import { type Agents } from "./delegate.ts";
import { type Role } from "./tracing.ts";
import { tools } from "./tools.ts";
import { thinking, type Catalog } from "./models.ts";
import { declarations } from "./declarations.ts";
import coordinator from "./skills/coordinate.md" with { type: "text" };
import reviewer from "./skills/review.md" with { type: "text" };
import challenger from "./skills/challenge.md" with { type: "text" };
import ask from "./skills/ask.md" with { type: "text" };
import rubric from "./skills/rubric.md" with { type: "text" };
import { rubricTask } from "./rubric-task.ts";
const skills = { coordinator, reviewer, challenger, ask, rubric };
const roles = ["coordinator", "reviewer", "challenger"] as const;
export const skillDigest = fingerprint(skills);
export const toolDigest = fingerprint(["protocol/2", JSON.stringify(roles.map(declarations))]);
function model({ provider, modelId, effort }: Choice) {
  return { model: { provider, modelId }, thinkingLevel: thinking({ provider, modelId, effort }) };
}
function register(
  registry: ReturnType<typeof createRegistry>,
  role: keyof typeof skills,
  list: ToolRegistration[],
  maxTurns: number,
  hooks: NonNullable<import("@earendil-works/pi-durable").Extension["hooks"]> = [],
  code?: Effect.Success<ReturnType<typeof reviewCodemode>>,
): AgentChange {
  const extension = defineExtension({ name: role, tools: list, hooks });
  registry.install(extension);
  return {
    instructions: skills[role],
    extensions: code ? [extension, code.extension] : [extension],
    tools: code ? [...list, ...code.tools] : list,
    modelTools: code ? [...list, ...code.modelTools] : list,
    cwd: null,
    maxTurns,
  };
}
function judges(assignments: Catalog["assignments"], options: ReviewOptions, deadline: number) {
  return rubricTask(
    assignments,
    (tier) => ({
      ...model(tier === "fast" ? options.fast : options.coordinator),
      instructions: rubric,
      tools: [],
      modelTools: [],
      extensions: [],
      cwd: null,
      maxTurns: 1,
      compaction: { enabled: false },
    }),
    deadline,
  );
}
export const agents = Effect.fnUntraced(function* (
  job: ReviewJob,
  options: ReviewOptions,
  { assignments, models }: Catalog,
) {
  const services = yield* Effect.context<never>();
  const prior = yield* priorTools(job);
  const code = yield* reviewCodemode(frozenReviewer(job));
  const registry = createRegistry();
  registry.install(code.extension);
  const task = judges(assignments, options, job.lease.deadlineMs);
  registry.install(defineExtension({ name: "rubric", tasks: [task] }));
  const configs = new Map<Role, AgentChange>();
  const agent: Agents = (role, tier = "fast") => {
    const choice = options[role === "reviewer" ? tier : role];
    const resolved = models.getModel(choice.provider, choice.modelId);
    const compaction = resolved && policy(role, resolved);
    return { ...configs.get(role), ...model(choice), compaction: compaction ?? { enabled: false } };
  };
  for (const role of roles) {
    const list = tools({ job, role, options, agent, assignments, models }, services);
    const hooks = [compact(job, role, options.limits)];
    if (role === "coordinator") {
      list.push(...prior);
      hooks.push(continuation);
    }
    configs.set(
      role,
      register(
        registry,
        role,
        list,
        role === "coordinator" ? rootTurns : 12,
        hooks,
        role === "reviewer" ? code : undefined,
      ),
    );
  }
  return { agent, registry, task };
});
export function answerAgent(choice: Choice, list: ToolRegistration[]) {
  const registry = createRegistry();
  const agent: AgentChange = {
    ...register(registry, "ask", list, 8),
    ...model(choice),
    compaction: { enabled: false },
  };
  return { registry, agent };
}
