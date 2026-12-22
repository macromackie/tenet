import { isRecord, sameBatch, matchesGuard } from "./checklist-guard.ts";
import { copyJson, isJsonValue, type JsonValue } from "@earendil-works/chord/json";
import { extendIndex } from "./checklist-index.ts";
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
  skip?: ReadonlySet<string>,
) {
  for (const key of Object.keys(old)) if (!Object.hasOwn(next, key)) delete old[key];
  for (const [key, item] of Object.entries(next)) {
    if (item === undefined) {
      delete old[key];
      continue;
    }
    const before = previous?.[key];
    if (before === item) continue;
    if (skip?.has(key)) continue;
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

function patchRows<T>(
  target: JsonValue[],
  items: readonly T[],
  before: readonly T[],
  same: (a: T, b: T) => boolean,
) {
  for (const [i, item] of items.entries()) {
    const prior = before[i];
    if (prior === item || (prior && same(item, prior))) continue;
    if (i >= target.length) target.push(copyJson(checked(item)));
    else {
      const value = update(target[i], item, prior);
      if (target[i] !== value) target[i] = value;
    }
  }
  if (items.length < target.length) target.splice(items.length);
}
// Only the active transaction owns both the draft and its detached pre-reduction state.
export function writeReduction({
  owner,
  draft,
  previous,
  doc,
  appendEvidence = false,
}: {
  owner: object;
  draft: { state: JsonValue };
  previous: ChecklistDoc;
  appendEvidence?: boolean;
  doc: ChecklistDoc;
}) {
  const old = draft.state;
  if (!old || typeof old !== "object" || Array.isArray(old)) {
    writeState(draft, doc, owner);
    rememberSession({ owner, doc, pending: true, replaced: previous });
    return;
  }
  const skip = appendLogs(old, doc, appendEvidence);
  if (Array.isArray(old.claims)) {
    patchRows(
      old.claims,
      doc.claims,
      previous.claims,
      (a, b) => a.id === b.id && a.version === b.version,
    );
    skip.add("claims");
  }
  if (Array.isArray(old.batches)) {
    patchRows(
      old.batches,
      doc.batches,
      previous.batches,
      (a, b) => a.parts === b.parts && sameBatch(a, b),
    );
    skip.add("batches");
  }
  fields(old, doc, previous, skip);
  extendIndex(previous, doc);
  rememberSession({ owner, doc, pending: true, replaced: previous });
}

function appendLogs(old: Record<string, JsonValue>, doc: ChecklistDoc, appendEvidence: boolean) {
  const keys: (keyof ChecklistDoc)[] = ["operations", "consultations", "deliveries"];
  if (appendEvidence) keys.push("evidence");
  const skip = new Set<string>();
  for (const key of keys) {
    const items = doc[key];
    const target = old[key];
    if (!Array.isArray(target) || !Array.isArray(items)) continue;
    for (let i = target.length; i < items.length; i++) target.push(copyJson(checked(items[i])));
    skip.add(key);
  }
  return skip;
}
