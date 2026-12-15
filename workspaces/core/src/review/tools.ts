import { Effect, type Context as Services } from "effect";
import * as P from "./protocol.ts";
import { decode, durable, invalid } from "./errors.ts";
import { declarations } from "./declarations.ts";
import {
  defineTool,
  ROOT_CONVERSATION_ID,
  type ToolExecutionApi,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import { classify } from "./classify.ts";
import { diff } from "./diff.ts";
import { graph } from "./graph.ts";
import { readFile, search } from "./read.ts";

import { spawn, type Agents } from "./spawn.ts";
import { recordReads, reviewDoc, type Child, type Role, type ReviewState } from "./state.ts";
import type { Investigation } from "./boundary.ts";

const inspect = Effect.fnUntraced(function* (
  name: string,
  raw: unknown,
  investigation: Investigation,
) {
  if (name === "search") {
    const data = yield* decode(P.Search, raw);
    return yield* P.result(P.SearchResult, yield* search(data, investigation));
  }
  const data = yield* decode(P.Read, raw);
  if (data.kind === "diff") return yield* P.result(P.DiffResult, yield* diff(data, investigation));
  if (data.kind === "graph")
    return yield* P.result(P.GraphResult, yield* graph(data, investigation));
  if (data.path === ".")
    return yield* P.result(
      P.Wording,
      investigation.wording.filter((c) => c.side === data.side),
    );
  return yield* P.result(P.FileResult, yield* readFile(data, investigation));
});

const checklist = Effect.fnUntraced(function* (
  state: ReviewState,
  ids: readonly string[],
  raw: unknown,
) {
  const { page = 1 } = yield* decode(P.Page, raw);
  const items = yield* Effect.forEach(ids.slice((page - 1) * 50, page * 50), (id) =>
    Effect.gen(function* () {
      const { investigation } = yield* state.get(id);
      return { ...investigation.item, status: yield* state.status(id) };
    }),
  );
  return yield* P.result(P.Checklist, items);
});

const assignmentId = Effect.fnUntraced(function* (
  raw: unknown,
  child: Child | undefined,
  requested: readonly string[],
) {
  if (!raw || typeof raw !== "object" || !("id" in raw))
    return yield* invalid("Missing assignment ID");
  const { id } = yield* decode(P.Lookup, { id: raw.id });
  if (child && id !== child.id) return yield* invalid("Outside assignment");
  if (!requested.includes(id)) return yield* invalid("Outside active review");
  return id;
});

const execute = Effect.fnUntraced(function* (
  state: ReviewState,
  role: Role,
  name: string,
  raw: unknown,
  api: ToolExecutionApi,
  context: Context,
) {
  const doc = yield* durable(() => api.snapshot(reviewDoc, context));
  if (!doc) return yield* invalid("Missing review");
  const child = doc.children.find((c) => c.conversation === api.conversationId);
  if (role === "coordinator") {
    if (api.conversationId !== ROOT_CONVERSATION_ID) return yield* invalid("Invalid coordinator");
  } else if (!child || child.role !== role || child.done)
    return yield* invalid("Missing assignment");
  if (name === "checklist") return yield* checklist(state, child ? [child.id] : doc.requested, raw);
  const id = yield* assignmentId(raw, child, doc.requested);
  const { investigation } = yield* state.get(id);
  return yield* runTool(state, name, raw, api, context, investigation, child);
});

const runTool = Effect.fnUntraced(function* (
  state: ReviewState,
  name: string,
  raw: unknown,
  api: ToolExecutionApi,
  context: Context,
  investigation: Investigation,
  child: Child | undefined,
) {
  if (name === "submit" && child)
    return yield* P.result(P.Status, yield* state.submit(child, raw, api, context));
  if (name === "classify") {
    yield* decode(P.Lookup, raw);
    const hint = yield* classify(investigation.item, api.models, state.options, state.budget);
    const output = yield* P.result(P.Routing, { depth: hint.depth });
    return "usage" in hint && hint.usage ? { ...output, usage: hint.usage } : output;
  }
  const exit = yield* Effect.exit(inspect(name, raw, investigation));
  yield* durable(() =>
    api.commit((tx) => Effect.runPromise(recordReads(tx, investigation)), context),
  );
  return yield* exit;
});

type Loadout = { role: Role; declarations: ReturnType<typeof declarations> };
export function tools(
  { role, declarations }: Loadout,
  state: ReviewState,
  agent: Agents,
  services: Services.Context<never>,
): ToolRegistration[] {
  const run = Effect.runPromiseWith(services);
  return declarations.map((declaration) =>
    defineTool({
      ...declaration,
      replay: declaration.name === "classify" ? "unsafe" : "safe",
      executionMode: declaration.name === "submit" ? "sequential" : "parallel",
      execute(raw, api, context) {
        const options = { signal: context.abortSignal };
        if (declaration.name === "review")
          return run(spawn(raw, api, context, state, agent), options);
        return run(execute(state, role, declaration.name, raw, api, context), options);
      },
    }),
  );
}
