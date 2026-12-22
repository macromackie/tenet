import { copyJson, isJsonValue, type JsonValue } from "@earendil-works/chord/json";
import { Schema } from "effect";
import { type ChecklistDoc, archivedChecklist } from "../../check/index.ts";

export const detached = archivedChecklist;
const MAX_PENDING = 4;

type SessionCache = {
  latest: ChecklistDoc;
  pending: ChecklistDoc[];
};

const verifiedObjects = new WeakMap<object, ChecklistDoc>();
const sessions = new WeakMap<object, SessionCache>();

function isRecord(value: unknown): value is Record<string, unknown> {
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
const BATCH_KEYS = ["id", "role", "effort", "status", "submission", "answer"] as const;

function sameBatch(raw: unknown, batch: ChecklistDoc["batches"][number]) {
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

function matchesGuard(raw: Record<string, unknown>, doc: ChecklistDoc) {
  return (
    Object.keys(raw).length === Object.keys(doc).length &&
    SCALAR_KEYS.every((k) => raw[k] === doc[k]) &&
    matchesLengths(raw, doc) &&
    matchesBatches(raw.batches, doc.batches) &&
    matchesOperations(raw.operations, doc.operations) &&
    matchesActivity(raw.activity, doc.activity)
  );
}

function rememberSession({
  owner,
  doc,
  pending,
  replaced,
}: {
  owner: object;
  doc: ChecklistDoc;
  pending: boolean;
  replaced?: ChecklistDoc;
}) {
  let entry = sessions.get(owner);
  if (!entry) {
    entry = { latest: doc, pending: [] };
    sessions.set(owner, entry);
  } else {
    entry.latest = doc;
  }
  if (!pending) return;
  const idx = replaced ? entry.pending.lastIndexOf(replaced) : -1;
  if (idx >= 0) entry.pending[idx] = doc;
  else {
    entry.pending.push(doc);
    if (entry.pending.length > MAX_PENDING) entry.pending.shift();
  }
}

function claimPending(owner: object, value: Record<string, unknown>) {
  const entry = sessions.get(owner);
  if (!entry) return undefined;
  for (let i = entry.pending.length - 1; i >= 0; i--) {
    const candidate = entry.pending[i];
    if (candidate && matchesGuard(value, candidate)) {
      entry.pending.splice(i, 1);
      verifiedObjects.set(value, candidate);
      return candidate;
    }
  }
  return undefined;
}

export function rememberSeed(owner: object, doc: ChecklistDoc) {
  rememberSession({ owner, doc, pending: true });
}

export function bindSnapshot(owner: object, value: unknown) {
  if (!isRecord(value) || verifiedObjects.has(value)) return;
  claimPending(owner, value);
}

export function liveState(value: unknown, owner?: object) {
  if (!isRecord(value)) return detached(value);
  const verified = verifiedObjects.get(value);
  if (verified) return verified;
  const claimed = owner ? claimPending(owner, value) : undefined;
  if (claimed) return claimed;
  const doc = detached(value);
  verifiedObjects.set(value, doc);
  return doc;
}

export function draftState(owner: object, value: unknown) {
  if (!isRecord(value)) return detached(value);
  const entry = sessions.get(owner);
  if (entry) {
    for (let i = entry.pending.length - 1; i >= 0; i--) {
      const candidate = entry.pending[i];
      if (candidate && matchesGuard(value, candidate)) return candidate;
    }
    if (matchesGuard(value, entry.latest)) return entry.latest;
  }
  const doc = detached(value);
  rememberSession({ owner, doc, pending: false });
  return doc;
}

export function encodeState(doc: ChecklistDoc) {
  return checked(detached(doc));
}

const json = Schema.declare<JsonValue>(isJsonValue);
const checked = Schema.decodeUnknownSync(json);
function array({
  old,
  next,
  previous,
}: {
  old: JsonValue[];
  next: readonly unknown[];
  previous: unknown;
}) {
  let i = 0;
  for (const item of next) {
    if (i >= old.length) old.push(copyJson(checked(item)));
    else if (!Array.isArray(previous) || previous[i] !== item) {
      const value = update(old[i], item, Array.isArray(previous) ? previous[i] : undefined);
      if (old[i] !== value) old[i] = value;
    }
    i++;
  }
  if (i < old.length) old.splice(i);
  return old;
}

function update(old: JsonValue | undefined, next: unknown, previous?: unknown): JsonValue {
  if (next === null || typeof next !== "object") return checked(next);
  if (old === next) return old;
  if (Array.isArray(old) && Array.isArray(next)) return array({ old, next, previous });
  if (isRecord(old) && isRecord(next))
    return fields(old, next, isRecord(previous) ? previous : undefined);
  return copyJson(checked(next));
}

function fields(
  old: Record<string, JsonValue>,
  next: Readonly<Record<string, unknown>>,
  previous?: Readonly<Record<string, unknown>>,
) {
  for (const key of Object.keys(old)) if (!Object.hasOwn(next, key)) delete old[key];
  for (const [key, item] of Object.entries(next)) {
    if (item === undefined) {
      delete old[key];
      continue;
    }
    const before = previous?.[key];
    if (previous && before === item) continue;
    const value = update(old[key], item, before);
    if (old[key] !== value) old[key] = value;
  }
  return old;
}

export function writeState(draft: { state: JsonValue }, doc: ChecklistDoc, owner?: object) {
  if (owner) sessions.delete(owner);
  const next = encodeState(doc);
  const state = update(draft.state, next);
  if (state !== draft.state) draft.state = state;
}

// Only the active transaction owns both the draft and its detached pre-reduction state.
export function writeReduction({
  owner,
  draft,
  previous,
  doc,
}: {
  owner: object;
  draft: { state: JsonValue };
  previous: ChecklistDoc;
  doc: ChecklistDoc;
}) {
  const old = draft.state;
  if (!old || typeof old !== "object" || Array.isArray(old)) {
    writeState(draft, doc, owner);
    rememberSession({ owner, doc, pending: true, replaced: previous });
    return;
  }
  fields(old, doc, previous);
  rememberSession({ owner, doc, pending: true, replaced: previous });
}
