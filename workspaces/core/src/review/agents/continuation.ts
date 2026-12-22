import {
  GenerationTask,
  hook,
  ROOT_CONVERSATION_ID,
  UserEntry,
  type Cursor,
  type HookApi,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import type { ChecklistDoc, ReviewJob } from "../../check/index.ts";
import { listing } from "../inspection/checklist-view.ts";
import { pendingProbes } from "../journal/handles.ts";
import { document } from "../journal/pi-document.ts";
import { detached } from "../journal/checklist-state.ts";

const reminder = "Tenet checklist still open. ";
function recover(job: ReviewJob, doc: ChecklistDoc) {
  const steps = [];
  if (pendingProbes(job, doc).length) steps.push("Call probe({pending:true,wait:true}).");
  const open = listing(job, doc);
  for (const claim of open.slice(0, 5)) {
    const { id, openProposals, decisions, missingEvidence, validRefs } = claim;
    if (openProposals.length)
      steps.push(id + " delegate each proposal separately " + openProposals.join(","));
    else if (decisions.length) steps.push(id + " inspect and accept " + decisions.join(","));
    else
      steps.push(
        [
          id,
          missingEvidence.length ? "read " + missingEvidence.join(", ") : "decide",
          validRefs.map((r) => r.id).join(","),
        ].join(" "),
      );
  }
  if (open.length) steps.push("Use checklist({}) for exact refs and receipts.");
  return (
    reminder +
    steps.join(" ").slice(0, 800) +
    " Call finish alone. Accept only acceptableDecisions. Use {} if done. Prose cannot finish."
  );
}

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
      if (text.startsWith(reminder)) return true;
    }
    cursor = page.next;
  } while (cursor !== undefined);
  return false;
}
export const continuation = (job: ReviewJob) =>
  hook(GenerationTask, {
    async onYield(_answer, api, context) {
      void _answer;
      if (api.conversationId !== ROOT_CONVERSATION_ID) return;
      const primary = await api.snapshot(document, context);
      if (!primary?.root || detached(primary.state).phase !== "open") return;
      const key = "tenet.reminder." + primary.root;
      const again = await api.memo(key, !(await reminded(api, context)), context);
      if (again)
        return { kind: "continue" as const, continue: recover(job, detached(primary.state)) };
      return;
    },
  });
