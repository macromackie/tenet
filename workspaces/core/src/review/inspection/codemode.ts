import { Effect, Schema as S } from "effect";
import type { Context } from "@earendil-works/chord/context";
import { copyJson } from "@earendil-works/chord/json";
import {
  defineExtension,
  defineTool,
  hook,
  NestedCallDoc,
  ToolTask,
  wrapTool,
  type ToolExecutionApi,
  type ToolExecutionResult,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import { createCodemodeExtension } from "@earendil-works/pi-durable/codemode";
import { decode, problem, type CheckError, type ReviewJob } from "../../check/index.ts";
import { authorize as authorizeCall } from "../journal/pi-document.ts";
import { consultFrozen } from "./read.ts";
import { deliver } from "./nested-selection.ts";
import { Path } from "../../snapshot/index.ts";
import { Side } from "../../contracts/index.ts";
import { parameters } from "./declarations.ts";
import { ClaimRef, GraphOp, Search, type Call } from "../journal/protocol.ts";
import { durable } from "../journal/review-errors.ts";
import { Candidates, Response, Selection, limits, reviewSandbox, source } from "./sandbox.ts";

const common = { claim: ClaimRef, side: Side, cursor: S.optionalKey(S.Natural) };
const line = S.optionalKey(S.Natural.check(S.isGreaterThan(0)));
const File = S.Struct({ ...common, path: Path, startLine: line, endLine: line });
const Graph = S.Struct({ ...common, op: GraphOp, input: S.NonEmptyString });
const Parent = S.Struct({ taskId: S.Natural, callId: S.NonEmptyString });
const instruction =
  "Return { claim, items: [{ id, start, end }] } with one candidate ID from that claim and half-open UTF-16 offsets.";
const discovery = S.is(S.Struct({ calls: S.Tuple([]) }));
const memo = "tenet.codemode.parent";
const names = ["frozen_read", "frozen_search", "frozen_graph"];
const gap: ToolExecutionResult = {
  isError: true,
  output: [{ type: "text", text: "Selection unavailable. No evidence was delivered." }],
};

type Fx<A> = Effect.Effect<A, CheckError>;
type FrozenQuery =
  | ({ kind: "file" } & typeof File.Type)
  | ({ kind: "search" } & typeof Search.Type)
  | ({ kind: "graph" } & typeof Graph.Type);
export type FrozenSelection = typeof Selection.Type & { nestedTask: number; text: string };
export type CodemodeAdapter<C> = {
  authorize(
    api: ToolExecutionApi,
    context: Context,
  ): Fx<{ call: C; role: "worker"; deadlineMs: number }>;
  consult(input: {
    call: C;
    query: FrozenQuery;
    parent: typeof Parent.Type;
  }): Fx<typeof Candidates.Type>;
  deliver(input: { call: C; selection: FrozenSelection }): Fx<ToolExecutionResult>;
};

export function frozenWorker(job: ReviewJob): CodemodeAdapter<Call> {
  return {
    authorize: Effect.fnUntraced(function* (api: ToolExecutionApi, context: Context) {
      const call = yield* authorizeCall({ job, role: "worker" }, api, context);
      if (call.batch?.proposal !== null) return yield* problem("Invalid worker assignment");
      return {
        call,
        role: "worker" as const,
        deadlineMs: Math.min(call.batch.deadlineMs, job.lease.deadlineMs),
      };
    }),
    consult: consultFrozen,
    deliver,
  };
}

const parents = hook(ToolTask, {
  async beforeTool(call, api, context) {
    const { parent } = call;
    if (!parent) return names.includes(call.name) ? { block: "Nested calls only" } : undefined;
    if (!names.includes(call.name)) return { block: "Unavailable in scripts" };
    const bound = await api.memo(memo, { taskId: parent.taskId, callId: parent.callId }, context);
    if (bound.taskId !== parent.taskId || bound.callId !== parent.callId)
      return { block: "Parent mismatch" };
    return;
  },
  async afterTool(call, result, api, context) {
    if (!call.parent || result.isError) return;
    const saved = await api.memo(memo, context);
    if (
      !names.includes(call.name) ||
      !S.is(Parent)(saved) ||
      saved.taskId !== call.parent.taskId ||
      saved.callId !== call.parent.callId ||
      !S.is(Response)(result.structuredOutput)
    )
      return gap;
    return;
  },
});

const authorize = Effect.fnUntraced(function* <C>(
  host: CodemodeAdapter<C>,
  api: ToolExecutionApi,
  context: Context,
) {
  const access = yield* host.authorize(api, context);
  if (access.role !== "worker" || !(access.deadlineMs > api.now()) || context.abortSignal?.aborted)
    return yield* problem("Inactive worker");
  return access;
});
const query = Effect.fnUntraced(function* (name: string, raw: unknown) {
  if (name === "frozen_read") return { kind: "file" as const, ...(yield* decode(File, raw)) };
  if (name === "frozen_graph") return { kind: "graph" as const, ...(yield* decode(Graph, raw)) };
  return { kind: "search" as const, ...(yield* decode(Search, raw)) };
});
const nested = Effect.fnUntraced(function* <C>(
  host: CodemodeAdapter<C>,
  name: string,
  raw: unknown,
  api: ToolExecutionApi,
  context: Context,
) {
  const parent = yield* decode(Parent, yield* durable(() => api.memo(memo, context)));
  const key = api.callId.slice(parent.callId.length + 1);
  if (api.callId !== parent.callId + "/" + key || !S.is(Response.fields.key)(key))
    return yield* problem("Invalid nested call");
  const { call } = yield* authorize(host, api, context);
  const input = yield* query(name, raw);
  const candidates = yield* host.consult({ call, query: input, parent });
  const response = yield* decode(Response, { ...candidates, key, claim: input.claim });
  if (Buffer.byteLength(JSON.stringify(response)) > limits.nestedBytes)
    return yield* problem("Oversized response");
  return { structuredOutput: copyJson(response) };
});

const Text = S.Struct({ type: S.Literal("text"), text: S.String });
const output = Effect.fnUntraced(function* (result: ToolExecutionResult) {
  const [header, content] = yield* decode(S.Tuple([Text, Text]), result.output);
  if (
    result.isError ||
    result.diagnostics?.length ||
    S.is(S.Struct({ fullOutputPath: S.String }))(result.details) ||
    !/^Script completed\nWall time \d+\.\d seconds\nOutput:\n$/u.test(header.text) ||
    Buffer.byteLength(content.text) > 4096
  )
    return yield* problem("Invalid script output");
  return content;
});
function excerpt(response: typeof Response.Type, selected: typeof Selection.Type) {
  const { key, id, start, end } = selected;
  const matches = response.items.filter((item) => item.id === id);
  const item = matches[0];
  if (
    response.key !== key ||
    matches.length !== 1 ||
    !item ||
    end <= start ||
    end > item.text.length
  )
    return;
  const text = item.text.slice(start, end);
  return text.isWellFormed() ? text : undefined;
}
const selection = Effect.fnUntraced(function* (
  result: ToolExecutionResult,
  api: ToolExecutionApi,
  context: Context,
) {
  const content = yield* output(result);
  const selected = yield* decode(S.fromJsonString(Selection), content.text);
  const { key } = selected;
  const doc = yield* durable(() => api.snapshot(NestedCallDoc, api.taskId, key, context));
  const nested = doc?.result;
  if (
    doc?.kind !== "nested" ||
    !nested?.structured ||
    nested.isError ||
    nested.taskId !== doc.taskId
  )
    return yield* problem("Unverified nested call");
  const response = yield* decode(Response, nested.structuredOutput);
  const text = excerpt(response, selected);
  if (!text) return yield* problem("Invalid selection");
  return { ...selected, nestedTask: nested.taskId, text };
});

const outer = Effect.fnUntraced(function* <C>(
  host: CodemodeAdapter<C>,
  base: ToolRegistration,
  raw: unknown,
  api: ToolExecutionApi,
  context: Context,
) {
  const { deadlineMs } = yield* authorize(host, api, context);
  const agent = yield* durable(() => api.agent(context));
  if (
    agent.callable.some((t) => !names.includes(t.name)) ||
    agent.extensions.some((e) => e.namespace?.pending || e.namespaces?.some((n) => n.pending))
  )
    return gap;
  const args = yield* source(raw, deadlineMs - api.now());
  const result = yield* durable(() => base.execute(args, { ...api, env: undefined }, context));
  if (result.kind) return result;
  if (discovery(result.details)) {
    yield* authorize(host, api, context);
    return { output: [yield* output(result)] };
  }
  const chosen = yield* selection(result, api, context).pipe(Effect.option);
  if (chosen._tag === "None")
    return {
      isError: true,
      output: [{ type: "text" as const, text: "No evidence delivered. " + instruction }],
    };
  const { call } = yield* authorize(host, api, context);
  return yield* host.deliver({ call, selection: chosen.value });
});

export const reviewCodemode = Effect.fnUntraced(function* <C>(host: CodemodeAdapter<C>) {
  const sandbox = yield* reviewSandbox();
  const native = createCodemodeExtension({ sandbox, models: false, inlineBudget: 4096 });
  const model = native.tools?.[0];
  if (!model) return yield* problem("Missing codemode tool");
  const run = Effect.runPromiseWith(yield* Effect.context<never>());
  function frozen(name: string, schema: S.Constraint) {
    return defineTool({
      name,
      description: "Consult frozen inputs. Only the outer selection delivers evidence.",
      parameters: parameters(schema),
      structuredOutputSchema: parameters(Response),
      replay: "safe",
      callers: ["tools"],
      execute(raw, api, context) {
        return run(
          nested(host, name, raw, api, context).pipe(Effect.catch(() => Effect.succeed(gap))),
          { signal: context.abortSignal },
        );
      },
    });
  }
  const tools: ToolRegistration[] = [
    model,
    frozen("frozen_read", File),
    frozen("frozen_search", Search),
    frozen("frozen_graph", Graph),
  ];
  const wrap = wrapTool(model, (base) => ({
    ...base,
    description:
      "Run an async JavaScript body using await tools.frozen_read, frozen_search or frozen_graph. Use the inline signatures. Do not print or store output. " +
      instruction,
    execute(raw, api, context) {
      return run(
        outer(host, base, raw, api, context).pipe(Effect.catch(() => Effect.succeed(gap))),
        { signal: context.abortSignal },
      );
    },
  }));
  const extension = defineExtension({ ...native, tools, hooks: [parents], wraps: [wrap] });
  return { extension, tools, modelTools: [model] };
});
