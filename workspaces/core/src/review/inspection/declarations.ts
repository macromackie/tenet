import { Schema } from "effect";
import { copyJson, type JsonValue } from "@earendil-works/chord/json";
import {
  Page,
  Policy,
  ReadResult,
  Search,
  ProbeObject,
  DelegateRequest,
  PinnedDelegate,
  Report,
  Update,
  Finish,
} from "../journal/protocol.ts";
import type { Role } from "../journal/tracing.ts";
import { ReadTool } from "./read-schema.ts";
function inline(item: JsonValue, definitions: Record<string, JsonValue>): JsonValue {
  if (!item || typeof item !== "object") return item;
  if (Array.isArray(item)) return item.map((v) => inline(v, definitions));
  if (typeof item.$ref === "string") {
    const def = definitions[item.$ref.split("/").at(-1) ?? ""];
    if (def) return inline(def, definitions);
  }
  const value = Object.fromEntries(
    Object.entries(item).map(([k, v]) => [k, inline(v, definitions)]),
  );
  return homogeneous(value);
}
function homogeneous(value: Record<string, JsonValue>) {
  const { prefixItems, items, minItems } = value;
  if (
    Array.isArray(prefixItems) &&
    prefixItems.length === 1 &&
    typeof minItems === "number" &&
    minItems >= 1 &&
    JSON.stringify(prefixItems[0]) === JSON.stringify(items)
  )
    delete value.prefixItems;
  return value;
}
export function parameters(schema: Schema.Constraint) {
  const doc = Schema.toJsonSchemaDocument(schema, { onExcessProperty: "error" });
  const definitions = Object.fromEntries(
    Object.entries(doc.definitions).map(([k, v]) => [k, copyJson(v)]),
  );
  const value = inline(copyJson(doc.schema), definitions);
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function tool(name: string, description: string, schema: Schema.Constraint) {
  return { name, description, parameters: parameters(schema) };
}
const common = [
  tool(
    "policy",
    "Pass claim and all:true for all bound policies including parents on both sides of equivalence. Cite items by ref. Continue with cursor=next. For a single policy omit all and optionally select side, path and lines.",
    Policy,
  ),
  tool(
    "read",
    "Pass claim and kind, or only items (1–8 distinct file or diff requests, each with claim, kind and path). Keep batches under 16 KiB. Cite ranges by ref. Diffs are context only. policy defaults to the owning document, optional path for a bound parent. file requires path. Both take optional startLine/endLine. diff takes from (base or previous), optional path for hunks. graph requires op (e.g. imports) and input (path or symbol). subjects lists assigned member IDs and paths, including those outside the preview. probe takes input (P number). Only graph and probe use input. Omit side for policy and file to use policySide and codeSide. For equivalence use kind policy with all:true to read both sides and parents. Continue with cursor=next.",
    ReadTool,
  ),
  tool(
    "search",
    "Pass claim, side and exactly one of term or terms. Use terms for up to 32 literal alternatives instead of regex |. Modes are literal (default), regex (atoms, classes, anchors, ? * +) or glob (paths). Optional scope, glob and 0–5 context lines.",
    Search,
  ),
  tool(
    "probe",
    "Choose one of target (P number), targets (P numbers) or pending:true. pending selects only unsettled required probes. Request settled receipts explicitly by P number. Set wait:true to await results. Use read of kind probe for details.",
    ProbeObject,
  ),
  tool(
    "read_tool_result",
    "Read a result handle. Continue with its cursor and the same literal search. Limit is payload bytes. Cite only returned refs.",
    ReadResult,
  ),
];
function root(pinned: boolean) {
  return [
    tool(
      "checklist",
      "List open review claims (C numbers), pending probes (P numbers), scope, governed paths, budget and challenges. G numbers point to shared paths and evidence diagnostics in sets. Filter by state or continue with cursor=next. Optional undeliveredReceipts lists settled P numbers. Page with receiptCursor=nextReceipt.",
      Page,
    ),
    ...common,
    delegate(pinned),
    tool(
      "update",
      "Accept current acceptableDecisions with accept or acceptAll:true, decide for decisions keyed by claim (C1), or reopen for unresolved claims.",
      Update,
    ),
    tool(
      "finish",
      "Call alone. Accept current acceptableDecisions with accept or acceptAll:true. Confirmed proposals already count. Use {} if done, or decide with claim (C1), outcome, reason and E refs. Include a counterexample for each pass.",
      Finish,
    ),
  ];
}
const child = [
  ...common,
  tool(
    "report",
    "Supply batch (B1), decisions with claim (C1), outcome, reason and your delivered refs (E1, E1:L37-L42 or {ref,quote}). A defect anchor must match a cited span exactly. Include a counterexample for pass. Omit receipts when required is empty. Never include contextual tools. Set final on the last report.",
    Report,
  ),
];
function delegate(pinned: boolean) {
  const description =
    "Choose exactly one of selection (open semantic claims), rows (contract names), claims (C IDs), parts or proposal (V ID for independent verification). Partition by claim or auto (up to four per row). Start required probes and confirm new proposals concurrently.";
  return tool(
    "delegate",
    description + (pinned ? " Worker effort is pinned." : " Omit effort for the default."),
    pinned ? PinnedDelegate : DelegateRequest,
  );
}
const pinnedRoot = root(true);
const defaultRoot = root(false);
export function declarations(role: Role, pinned = false) {
  if (role !== "coordinator") return child;
  return pinned ? pinnedRoot : defaultRoot;
}
