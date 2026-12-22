import {
  createRegistry,
  defineExtension,
  type AgentChange,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import { Effect } from "effect";
import { reviewCodemode, frozenWorker } from "../inspection/codemode.ts";
import { priorTools } from "../history/prior.ts";
import { compact, policy } from "../provider/compaction.ts";
import { continuation } from "./continuation.ts";
import { rootTurns } from "../provider/budget.ts";
import type { ReviewJob, Choice } from "../../check/index.ts";
import type { ReviewOptions } from "../provider/review-options.ts";
import type { Agents } from "./worker-lifecycle.ts";
import type { Role } from "../journal/tracing.ts";
import { tools } from "./register-tools.ts";
import { thinking, catalog } from "../provider/model-catalog.ts";
import type { Catalog } from "../provider/guard-stream.ts";
import { skills, roles } from "./instructions.ts";
import { rubricTask } from "./rubric-task.ts";
function model({ provider, modelId, effort }: Choice) {
  return { model: { provider, modelId }, thinkingLevel: thinking({ provider, modelId, effort }) };
}
function register(
  registry: ReturnType<typeof createRegistry>,
  role: keyof typeof skills,
  list: ToolRegistration[],
  maxTurns: number,
  hooks: NonNullable<import("@earendil-works/pi-durable").Extension["hooks"]> = [],
) {
  const extension = defineExtension({ name: role, tools: list, hooks });
  registry.install(extension);
  return {
    instructions: skills[role],
    extensions: [extension],
    tools: list,
    modelTools: list,
    cwd: null,
    maxTurns,
  };
}
function judges(assignments: Catalog["assignments"], options: ReviewOptions, deadline: number) {
  return rubricTask(
    assignments,
    {
      ...model(options.worker),
      instructions: skills.rubric,
      tools: [],
      modelTools: [],
      extensions: [],
      cwd: null,
      maxTurns: 1,
      compaction: { enabled: false },
    },
    deadline,
  );
}
type AgentInput = { job: ReviewJob; options: ReviewOptions; onReportRejected: () => void };
export const agents = Effect.fnUntraced(function* ({ job, options, onReportRejected }: AgentInput) {
  const { assignments, models } = catalog();
  const services = yield* Effect.context<never>();
  const prior = yield* priorTools(job);
  const code = yield* reviewCodemode(frozenWorker(job));
  const registry = createRegistry();
  registry.install(code.extension);
  const task = judges(assignments, options, job.lease.deadlineMs);
  registry.install(defineExtension({ name: "rubric", tasks: [task] }));
  const confirmations = new Map<number, (proposal: string) => void>();
  const configs = new Map<Role, ReturnType<typeof register>>();
  const agent: Agents = (assignment) => {
    const role = assignment === "coordinator" ? assignment : assignment.role;
    const choice =
      assignment === "coordinator"
        ? options.coordinator
        : { ...options.worker, effort: assignment.effort };
    const resolved = models.getModel(choice.provider, choice.modelId);
    const compaction = resolved && policy(role, resolved);
    const config = configs.get(role);
    const base = { ...config, ...model(choice), compaction: compaction ?? { enabled: false } };
    if (!config || assignment === "coordinator" || assignment.proposal) return base;
    return {
      ...base,
      extensions: [...config.extensions, code.extension],
      tools: [...config.tools, ...code.tools],
      modelTools: [...config.modelTools, ...code.modelTools],
    };
  };
  for (const role of roles) {
    const list = tools(
      { job, confirmations, role, options, agent, assignments, models, onReportRejected },
      services,
    );
    const hooks = [compact(job, role, options.limits), continuation(job)];
    if (role === "coordinator") list.push(...prior);
    const turns = role === "coordinator" ? rootTurns : Math.max(rootTurns, 64);
    configs.set(role, register(registry, role, list, turns, hooks));
  }
  return { agent, registry, task, models, assignments };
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
