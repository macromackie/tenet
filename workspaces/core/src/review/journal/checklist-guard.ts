import type { ChecklistDoc } from "../../check/index.ts";
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function arrayLen(value: unknown) {
  return Array.isArray(value) ? value.length : -1;
}

function optionalArrayLen(value: unknown) {
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value.length : -1;
}

const LIST_KEYS = [
  "rows",
  "claims",
  "proposals",
  "decisions",
  "evidence",
  "findings",
  "settledProbes",
  "gaps",
] as const;
const OPTIONAL_LIST_KEYS = ["consultations", "deliveries"] as const;
const SCALAR_KEYS = ["schema", "identity", "run", "plan", "version", "phase"] as const;
const SPEND_KEYS = ["requests", "tokens", "usd", "uncertainTokens", "compactions"] as const;
const BATCH_KEYS = [
  "id",
  "role",
  "effort",
  "status",
  "submission",
  "answer",
  "conversation",
  "task",
  "proposal",
  "deadlineMs",
  "worker",
] as const;

export function sameBatch(raw: unknown, batch: ChecklistDoc["batches"][number]) {
  return (
    isRecord(raw) &&
    BATCH_KEYS.every((k) => raw[k] === batch[k]) &&
    arrayLen(raw.reports) === batch.reports.length
  );
}

function matchesBatches(raw: unknown, expected: ChecklistDoc["batches"]) {
  return (
    Array.isArray(raw) &&
    raw.length === expected.length &&
    expected.every((b, i) => sameBatch(raw[i], b))
  );
}

function matchesActivity(raw: unknown, expected: ChecklistDoc["activity"]) {
  if (!isRecord(raw) || !isRecord(raw.spend)) return false;
  const spend = raw.spend;
  return (
    raw.deadlineMs === expected.deadlineMs &&
    raw.scope === expected.scope &&
    SPEND_KEYS.every((k) => spend[k] === expected.spend[k])
  );
}

function matchesOperations(raw: unknown, expected: ChecklistDoc["operations"]) {
  if (!Array.isArray(raw) || raw.length !== expected.length) return false;
  if (!expected.length) return true;
  const last = expected.at(-1);
  const actual = raw.at(-1);
  return !!last && isRecord(actual) && actual.key === last.key && actual.args === last.args;
}

function matchesLengths(raw: Record<string, unknown>, doc: ChecklistDoc) {
  return (
    LIST_KEYS.every((k) => arrayLen(raw[k]) === doc[k].length) &&
    OPTIONAL_LIST_KEYS.every((k) => optionalArrayLen(raw[k]) === doc[k]?.length)
  );
}

export function matchesGuard(raw: Record<string, unknown>, doc: ChecklistDoc) {
  return (
    Object.keys(raw).length === Object.keys(doc).length &&
    SCALAR_KEYS.every((k) => raw[k] === doc[k]) &&
    matchesLengths(raw, doc) &&
    matchesBatches(raw.batches, doc.batches) &&
    matchesOperations(raw.operations, doc.operations) &&
    matchesActivity(raw.activity, doc.activity)
  );
}
