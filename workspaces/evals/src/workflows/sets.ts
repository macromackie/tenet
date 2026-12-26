import type { Project } from "./project.ts";
import { calendar } from "./calendar.ts";
import { catalog } from "./catalog.ts";
import { delivery } from "./delivery.ts";
import { dispatch } from "./dispatch.ts";
import { imports } from "./imports.ts";
import { ledger } from "./ledger.ts";
import { publishing } from "./publishing.ts";
import { rollout } from "./rollout.ts";
import { studio } from "./studio.ts";
import { transit } from "./transit.ts";
import { venue } from "./venue.ts";
import { warehouse } from "./warehouse.ts";

export const fresh: Project[] = [calendar, catalog, imports, publishing, transit, venue];
export const large: Project[] = [rollout];

function tasksOf(projects: Project[], set: string) {
  return projects.flatMap((project) => project.tasks.map((task) => ({ project, task, set })));
}

export const workflows = tasksOf([delivery, studio, ledger, warehouse], "original");

export const sessionWorkflows = [
  ...workflows,
  ...tasksOf(fresh, "fresh"),
  ...tasksOf(large, "large"),
  ...tasksOf([dispatch], "dispatch"),
];
export type Workflow = (typeof sessionWorkflows)[number];

export function findWorkflow(name: string, choices = workflows) {
  const work = choices.find((w) => w.task.name === name);
  if (!work) throw new Error(`Unknown workflow: ${name}`);
  return work;
}
