import type { Failures } from "../journal/protocol.ts";
import type { CheckReport } from "../../check/index.ts";
import type { ReviewOptions } from "./review-options.ts";
import type { Attempt } from "./ledger.ts";

type Diagnostics = NonNullable<CheckReport["diagnostics"]>;
type Denial = NonNullable<Diagnostics["terminalDenial"]>;
type Exposure = NonNullable<Diagnostics["peakExposure"]>;
const counts = () => ({ tokens: 0, usd: 0, calls: 0, spawns: 0, context: 0, deadline: 0 });

function maximum(peak: Exposure, value: Exposure) {
  return { tokens: Math.max(peak.tokens, value.tokens), usd: Math.max(peak.usd, value.usd) };
}

function assignment(role: string, verification?: boolean): Denial["role"] {
  if (role === "coordinator" || role === "ask" || role === "rubric") return role;
  return verification ? "confirmation" : "worker";
}

export class BudgetDiagnostics {
  private peakPending = { tokens: 0, usd: 0 };
  private peakExposure = { tokens: 0, usd: 0 };
  private readonly denialsByDimension = counts();
  private readonly denialsByRole = {
    coordinator: counts(),
    worker: counts(),
    confirmation: counts(),
    rubric: counts(),
    ask: counts(),
  };
  private terminalDenial?: Denial;

  observe(pending: Exposure, spend: Exposure) {
    this.peakPending = maximum(this.peakPending, pending);
    this.peakExposure = maximum(this.peakExposure, spend);
  }

  deny(attempt: Pick<Attempt, "role" | "verification">, detail: Omit<Denial, "role">) {
    const role = assignment(attempt.role, attempt.verification);
    this.denialsByDimension[detail.dimension]++;
    this.denialsByRole[role][detail.dimension]++;
    if (role !== "rubric" || !this.terminalDenial) this.terminalDenial = { role, ...detail };
  }

  spawns(failures: Failures = {}) {
    for (const failure of Object.values(failures)) {
      if (failure.reason !== "Spawn budget exhausted") continue;
      const role = failure.proposal ? "confirmation" : "worker";
      this.denialsByRole[role].spawns++;
      this.denialsByDimension.spawns++;
      this.terminalDenial ??= { role, dimension: "spawns" };
    }
  }

  deadline() {
    if (this.terminalDenial?.dimension !== "deadline")
      this.deny({ role: "coordinator" }, { dimension: "deadline" });
  }

  report(effectiveLimits: ReviewOptions["limits"]) {
    const { peakPending, peakExposure, denialsByDimension, denialsByRole, terminalDenial } = this;
    const stats = { effectiveLimits, peakPending, peakExposure, denialsByDimension, denialsByRole };
    return terminalDenial ? { ...stats, terminalDenial } : stats;
  }
}
