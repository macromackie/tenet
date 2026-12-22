import { type Context as Services, Effect, Schema as S } from "effect";
import { defineTool, type ToolRegistration } from "@earendil-works/pi-durable";
import type { ReviewJob } from "../../check/index.ts";
import { redact } from "../journal/review-errors.ts";
import { authorize } from "../journal/pi-document.ts";
import { declarations, parameters } from "../inspection/declarations.ts";
import { checklist } from "../inspection/checklist-view.ts";
import { readToolResult } from "../inspection/deliver-result.ts";
import { read } from "../inspection/read.ts";
import { probe } from "../inspection/probe.ts";
import type { Catalog } from "../provider/guard-stream.ts";
import { DispatchObject, DispatchResult, result, type Call } from "../journal/protocol.ts";
import { delegate, dispatchWorker, type Agents } from "./worker-lifecycle.ts";
import { settle } from "./settle-worker.ts";
import { update_checklist, report } from "../inspection/update.ts";
import type { Fanout } from "./worker-summary.ts";
import type { Assignments, Role } from "../journal/tracing.ts";
type Setup = Fanout & {
  agent: Agents;
  onReportRejected: () => void;
  job: ReviewJob;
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
    case "dispatch":
      return dispatchWorker(c, setup, raw);
    case "report":
      return report({ c, raw }).pipe(
        Effect.tap((response) =>
          Effect.sync(() => {
            if (rejected(response)) return setup.onReportRejected();
            const notify = c.batch && setup.confirmations.get(c.batch.task);
            if (notify && S.is(Reported)(response.details))
              for (const id of response.details.refs) if (id.startsWith("V")) notify(id);
          }),
        ),
      );
    case "finish":
    case "update":
      return update_checklist(c, raw, name === "finish");
    default:
      return read(c, name, raw);
  }
}
export function tools(setup: Setup, services: Services.Context<never>): ToolRegistration[] {
  const run = Effect.runPromiseWith(services);
  const list = [...declarations(setup.role, setup.options.pinWorkerEffort)];
  if (setup.role === "coordinator")
    list.push({
      name: "dispatch",
      description: "Run one assignment",
      parameters: parameters(DispatchObject),
    });
  return list.map((d) =>
    defineTool({
      ...d,
      ...(d.name === "dispatch" ? { structuredOutputSchema: parameters(DispatchResult) } : {}),
      callers: d.name === "dispatch" ? ["tools"] : ["model"],
      replay: "safe",
      executionMode: ["report", "update", "finish"].includes(d.name) ? "sequential" : "parallel",
      execute(raw, api, context) {
        const work = Effect.gen(function* () {
          const call = yield* authorize(setup, api, context);
          return yield* invoke(call, setup, d.name, raw);
        }).pipe(
          Effect.catch((e) => {
            if (d.name === "report") setup.onReportRejected();
            return Effect.succeed(
              d.name === "dispatch"
                ? { structuredOutput: { errors: [redact(e.message)] }, isError: true }
                : result({ ok: false, complete: false, errors: [e.message] }),
            );
          }),
        );
        return run(work, { signal: context.abortSignal });
      },
      async cancel(raw, api, context) {
        void raw;
        if (d.name === "dispatch") await run(settle(setup.job, api, context).pipe(Effect.ignore));
      },
    }),
  );
}

const failure = S.Struct({ ok: S.Literal(false) });
const failedOutput = S.decodeUnknownOption(S.fromJsonString(failure));
function rejected(response: ReturnType<typeof result>) {
  if (response.isError || S.is(failure)(response.details)) return true;
  const block = response.output?.[0];
  return block?.type === "text" && failedOutput(block.text)._tag === "Some";
}

const Reported = S.Struct({ refs: S.Array(S.String) });
