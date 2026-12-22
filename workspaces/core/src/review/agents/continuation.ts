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
import { handle, pendingProbes } from "../journal/handles.ts";
import { liveBatch } from "../journal/protocol.ts";
import { document } from "../journal/pi-document.ts";
import { detached } from "../journal/checklist-state.ts";
import { unreported } from "./pending-groups.ts";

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

async function reminded(api: HookApi, context: Context, prefix: string) {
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
      if (text.startsWith(prefix)) return true;
    }
    cursor = page.next;
  } while (cursor !== undefined);
  return false;
}

async function firstReminder(api: HookApi, context: Context, key: string, prefix: string) {
  const sent = await reminded(api, context, prefix);
  return api.memo(key, !sent, context);
}

export const continuation = (job: ReviewJob) =>
  hook(GenerationTask, {
    async onYield(_answer, api, context) {
      void _answer;
      const primary = await api.snapshot(document, context);
      if (!primary?.root) return;
      const doc = detached(primary.state);
      if (doc.phase !== "open") return;
      if (api.conversationId === ROOT_CONVERSATION_ID) {
        const key = "tenet.reminder." + primary.root;
        if (!(await firstReminder(api, context, key, reminder))) return;
        return { kind: "continue" as const, continue: recover(job, doc) };
      }

      const batch = doc.batches.find((b) => b.conversation === api.conversationId && liveBatch(b));
      if (!batch) return;
      const missing = unreported(doc, batch);
      if (!missing.length) return;
      const prefix = "Tenet missing reports for " + batch.id + ": ";
      const key = "tenet.worker.reminder." + batch.id;
      if (!(await firstReminder(api, context, key, prefix))) return;
      const claims = missing.slice(0, 6).map((id) => handle(job.plan.claims, id));
      return {
        kind: "continue" as const,
        continue:
          prefix +
          claims.join(", ") +
          '. Call report({batch:"' +
          batch.id +
          '",decisions:[...],final:true}) now. ' +
          "Keep it concise. Mark missing support inconclusive.",
      };
    },
  });
