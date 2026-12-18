import { Schema } from "effect";
import { copyJson, type JsonValue } from "@earendil-works/chord/json";
import {
  Page,
  ReadObject,
  ReadResult,
  Search,
  ProbeObject,
  DelegateObject,
  Report,
  Update,
  Finish,
} from "./protocol.ts";
import type { Role } from "./tracing.ts";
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
    "read",
    "Always pass claim (e.g. C1) and kind. policy defaults to the owning document, optional path for a bound parent. file requires path. Both take optional startLine/endLine. diff takes from (base or previous), optional path for hunks. graph requires op (e.g. imports) and input (path or symbol). subjects lists assigned member IDs and paths, including those outside the preview. probe takes input (P number). Only graph and probe use input. Omit side for policy and file to use policySide and codeSide. For equivalence policies specify base or head. Continue with cursor=next.",
    ReadObject,
  ),
  tool(
    "search",
    "Pass claim, side and term. Modes are literal (default), regex (atoms, classes, anchors, ? * +) or glob (paths). Optional scope, glob and 0–5 context lines.",
    Search,
  ),
  tool(
    "probe",
    "Choose one of target (P number), targets (P numbers) or pending:true. Run linked probes concurrently. Set wait:true for each receipt. Use read of kind probe for details.",
    ProbeObject,
  ),
  tool(
    "read_tool_result",
    "Read a result handle. Continue with its cursor and the same literal search. Limit is payload bytes. Cite only returned refs.",
    ReadResult,
  ),
];
const root = [
  tool(
    "checklist",
    "List open review claims (C numbers), pending probes (P numbers), scope, governed paths, budget and challenges. G numbers point to shared paths and evidence diagnostics in sets. Filter any state or continue with cursor=next.",
    Page,
  ),
  ...common,
  tool(
    "delegate",
    "Send a fresh worker exactly one of claims (C numbers), parts, or proposal (V number for independent verification). Omit effort for the configured default. Choose low, medium or high only when the caller has not pinned effort.",
    DelegateObject,
  ),
  tool(
    "update",
    "Accept only acceptableDecisions, decide for decisions keyed by claim (C1), or reopen for unresolved claims.",
    Update,
  ),
  tool(
    "finish",
    "Call alone. Use accept only for current acceptableDecisions. Confirmed proposals already count. Use {} if done, or decide with claim (C1), outcome, reason and E refs. Include a counterexample for each pass.",
    Finish,
  ),
];
const child = [
  ...common,
  tool(
    "report",
    "Supply batch (B1), decisions with claim (C1), outcome, reason and your E refs. Include a counterexample for pass. Set final on the last report.",
    Report,
  ),
];
export function declarations(role: Role) {
  return role === "coordinator" ? root : child;
}
