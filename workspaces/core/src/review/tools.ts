import { type Context as Services, Effect } from "effect";
import { defineTool, type ToolRegistration } from "@earendil-works/pi-durable";
import type { ReviewJob } from "../check/index.ts";
import { authorize, type Call } from "./document.ts";
import { declarations } from "./declarations.ts";
import { checklist } from "./checklist.ts";
import { readToolResult } from "./delivery.ts";
import { read } from "./read.ts";
import { probe } from "./probe.ts";
import type { Catalog } from "./models.ts";
import { result } from "./protocol.ts";
import { delegate, settle, type Agents } from "./delegate.ts";
import { update_checklist, report } from "./update.ts";
import type { ReviewOptions } from "./provider.ts";
import type { Assignments, Role } from "./tracing.ts";
type Setup = {
  agent: Agents;
  job: ReviewJob;
  options: ReviewOptions;
  role: Role;
  assignments: Assignments;
  models: Catalog["models"];
};
function invoke(c: Call, setup: Setup, name: string, raw: unknown) {
  switch (name) {
    case "checklist":
      return checklist(c, raw);
    case "read_tool_result":
      return readToolResult(c, raw);
    case "probe":
      return probe(c, raw);
    case "delegate":
      return delegate(c, setup, raw);
    case "report":
      return report({ c, raw });
    case "finish":
    case "update":
      return update_checklist(c, raw, name === "finish");
    default:
      return read(c, name, raw);
  }
}
export function tools(setup: Setup, services: Services.Context<never>): ToolRegistration[] {
  const run = Effect.runPromiseWith(services);
  return declarations(setup.role).map((d) =>
    defineTool({
      ...d,
      description:
        d.name === "delegate" && setup.options.pinWorkerEffort
          ? d.description + " Effort is pinned. Omit effort."
          : d.description,
      callers: ["model"],
      replay: "safe",
      executionMode: ["report", "update", "finish"].includes(d.name) ? "sequential" : "parallel",
      execute(raw, api, context) {
        const work = Effect.gen(function* () {
          const call = yield* authorize(setup, api, context);
          return yield* invoke(call, setup, d.name, raw);
        }).pipe(
          Effect.catch((e) =>
            Effect.succeed(result({ ok: false, complete: false, errors: [e.message] })),
          ),
        );
        return run(work, { signal: context.abortSignal });
      },
      async cancel(raw, api, context) {
        void raw;
        if (d.name === "delegate") await run(settle(setup.job, api, context).pipe(Effect.ignore));
      },
    }),
  );
}
