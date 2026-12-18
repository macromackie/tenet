import { UserEntry, type EntryRecord } from "@earendil-works/pi-durable";
import type { ChecklistDoc } from "../check/index.ts";
import { hashBytes } from "../snapshot/index.ts";

export function assignmentDelivery(doc: ChecklistDoc, entry: EntryRecord) {
  if (!UserEntry.is(entry) || entry.conversationId === 1) return;
  const message = entry.model?.[0];
  if (message?.role !== "user") return;
  const text =
    typeof message.content === "string"
      ? message.content
      : message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  const digest = hashBytes(new TextEncoder().encode(text));
  return doc.deliveries?.find(
    (d) =>
      d.producer === "assignment" && d.conversation === entry.conversationId && d.text === digest,
  );
}
