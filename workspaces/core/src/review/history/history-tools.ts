import { Effect, Schema as S } from "effect";
import {
  defineTool,
  ROOT_CONVERSATION_ID,
  type ToolExecutionApi,
  type ToolExecutionResult,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import { readReceipt } from "./receipt-lookup.ts";
import { type CheckError, decode, problem, type HistoryCitation } from "../../check/index.ts";
import type { History } from "./load-archive.ts";
import { parameters } from "../inspection/declarations.ts";
import { result } from "../journal/protocol.ts";
import { Read, Search, List, read, search } from "./history-queries.ts";

function hasEntry(input: typeof Read.Type) {
  return (
    input.entry !== undefined || input.conversation !== undefined || input.call || input.observation
  );
}
const run = Effect.fn("tenet.review.historyTool")(function* (
  histories: History[],
  finding: string | null,
  viewed: Map<string, HistoryCitation>,
  name: string,
  raw: unknown,
) {
  if (name === "history_read") {
    const input = yield* decode(Read, raw);
    const h = histories.find((h) => h.doc.run === input.run);
    if (!h) return yield* problem("Run outside verified history");
    const focus = h === histories[0] ? finding : null;
    if (input.receipt) {
      if (hasEntry(input))
        return yield* problem("Read a receipt or a conversation entry separately");
      return yield* readReceipt(h, input.receipt, input, viewed, focus);
    }
    return yield* read(h, input, viewed, focus);
  }
  const input = name === "history_search" ? yield* decode(Search, raw) : yield* decode(List, raw);
  const h = histories.find((h) => h.doc.run === input.run);
  if (!h) return yield* problem("Run outside verified history");
  return yield* search(h, input);
});
type Bind = (
  api: ToolExecutionApi,
  context: import("@earendil-works/chord/context").Context,
  name: string,
  raw: unknown,
  output: ToolExecutionResult,
) => Effect.Effect<void, CheckError>;
export function historyTools(
  histories: Effect.Effect<History[], CheckError>,
  finding: string | null,
  bind?: Bind,
) {
  const viewed = new Map<string, HistoryCitation>();
  function tool(name: string, description: string, schema: S.Constraint): ToolRegistration {
    return defineTool({
      name,
      description,
      parameters: parameters(schema),
      replay: "safe",
      callers: ["model"],
      executionMode: "parallel",
      execute(raw, api, context) {
        const action =
          bind && api.conversationId !== ROOT_CONVERSATION_ID
            ? Effect.fail(problem("Coordinator only"))
            : Effect.flatMap(histories, (all) => run(all, finding, viewed, name, raw));
        return Effect.runPromise(
          action.pipe(
            Effect.tap((output) => (bind ? bind(api, context, name, raw, output) : Effect.void)),
            Effect.catch((e) => Effect.succeed(result({ gaps: [e.message], complete: false }))),
          ),
          { signal: context.abortSignal },
        );
      },
    });
  }
  const list = [
    tool("history_list", "List archived conversation entries and calls.", List),
    tool(
      "history_read",
      "Read by conversation and entry (optional call, observation or artifact), or by receipt digest for diagnostics and output artifacts.",
      Read,
    ),
    tool("history_search", "Literal search through history including compacted entries.", Search),
  ];
  return { list, viewed };
}
