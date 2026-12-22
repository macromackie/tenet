import { assignmentDelivery } from "./assignment-entry.ts";
import type { EntryRecord } from "@earendil-works/pi-durable";
import type { ChecklistDoc, Consultation, Delivery, EntryLink } from "../../check/index.ts";
import { hashBytes } from "../../snapshot/index.ts";

export type JournalEntry = { doc: ChecklistDoc; entry: EntryRecord };
export type Page = ReturnType<typeof committed>;
export function deliveredRefs({ refs, page }: { refs: ChecklistDoc["evidence"]; page: Page }) {
  return refs.filter(
    (x) =>
      (page.refs.has(x.parent ?? x.id) || (x.receipt && page.refs.has(x.receipt))) &&
      (x.task === page.owner || !!x.parent) &&
      (!x.consultation || page.selected.has(x.consultation)),
  );
}
function resultDigest({ entry, call }: { entry: EntryRecord; call: string | null }) {
  const message = entry.model?.find((m) => m.role === "toolResult" && m.toolCallId === call);
  const text = message?.role === "toolResult" && !message.isError ? message.content[0] : null;
  return text?.type === "text" ? hashBytes(new TextEncoder().encode(text.text)) : null;
}
type Invocation = Pick<EntryLink, "conversation" | "task" | "call">;
export function committed({ doc, entry, link }: JournalEntry & { link: Invocation }) {
  const { conversation, task, call } = link;
  const digest = assignmentDelivery(doc, entry)?.text ?? resultDigest({ entry, call });
  const delivery = doc.deliveries?.find(
    (d) =>
      d.run === doc.run &&
      d.plan === doc.plan &&
      d.conversation === conversation &&
      d.task === task &&
      d.call === call &&
      d.text === digest,
  );
  const queries =
    doc.consultations?.filter(
      (q) =>
        q.run === doc.run &&
        q.plan === doc.plan &&
        q.conversation === conversation &&
        ((q.task === task && q.call === call) || delivery?.consultations.includes(q.id)),
    ) ?? [];
  return {
    details: provenance({ doc, delivery, queries }),
    claims: queries.flatMap((q) => q.claims.map((c) => c.claim)),
    selected: new Set(delivery?.consultations),
    refs: new Set(delivery?.refs),
    owner: delivery?.owner,
  };
}
function provenance({
  doc,
  delivery,
  queries,
}: {
  doc: ChecklistDoc;
  delivery: Delivery | undefined;
  queries: readonly Consultation[];
}) {
  const details: { -readonly [K in keyof EntryLink]?: EntryLink[K] } = { run: doc.run };
  if (delivery) details.delivery = delivery.text;
  if (queries.length) {
    details.consultations = queries.map((q) => q.id);
    details.available = [...new Set(queries.map((q) => q.artifact))];
    const history = queries.find((q) => q.history)?.history;
    if (history) details.history = history;
    const nested = queries.flatMap((q) =>
      q.nestedTask !== null && q.innerCall
        ? [{ task: q.nestedTask, call: q.innerCall, consultation: q.id }]
        : [],
    );
    if (nested.length) details.nested = nested;
  }
  return details;
}
