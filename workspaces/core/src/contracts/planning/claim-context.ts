import type { Project } from "../policy/project-view.ts";
import type { AuthorityPlan } from "./authority.ts";
import type { PlanClaim, Subject } from "./plan-schema.ts";
import type { Impact } from "./change-impact.ts";

export type Predicate = Omit<
  PlanClaim,
  "id" | "subjects" | "disposition" | "reason" | "governed" | "impact"
> & {
  governed: readonly string[];
  impact: readonly string[];
  members: readonly Subject[];
  force: boolean;
  gap: string | null;
  targetKey?: string;
};
export type Context = {
  scopes: Map<string, readonly string[]>;
  project: Project;
  authority: AuthorityPlan;
  impact: Impact;
};
