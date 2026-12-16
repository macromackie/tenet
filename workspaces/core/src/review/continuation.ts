import {
  GenerationTask,
  hook,
  ROOT_CONVERSATION_ID,
  UserEntry,
  type Cursor,
  type HookApi,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import { document } from "./document.ts";
import { detached } from "./state.ts";

export const rootTurns = 24;
const reminder =
  "Use checklist({}) to reconcile outstanding claims and call finish. A prose answer cannot settle the checklist.";

async function reminded(api: HookApi, context: Context) {
  let cursor: Cursor | undefined;
  do {
    const page = await api.entries({ order: "descending" }, 100, cursor, context);
    for (const e of page.items) {
      if (!UserEntry.is(e)) continue;
      const m = e.model?.[0];
      if (m?.role !== "user") continue;
      const text =
        typeof m.content === "string"
          ? m.content
          : m.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      if (text === reminder) return true;
    }
    cursor = page.next;
  } while (cursor !== undefined);
  return false;
}
export const continuation = hook(GenerationTask, {
  async onYield(_answer, api, context) {
    void _answer;
    if (api.conversationId !== ROOT_CONVERSATION_ID) return;
    const primary = await api.snapshot(document, context);
    if (!primary?.root || detached(primary.state).phase !== "open") return;
    const key = "tenet.reminder." + primary.root;
    const again = await api.memo(key, !(await reminded(api, context)), context);
    if (again) return { kind: "continue" as const, continue: reminder };
    return;
  },
});
