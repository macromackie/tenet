import { Effect } from "effect";
import type { Hazard } from "../../contracts/index.ts";
import type { FileOperations } from "../../graph/index.ts";
import { type Inspection, source, unsafe } from "../inspection.ts";
import { forwarding, leaks } from "./hazard-exports.ts";
import { allowance, copies, operations } from "./hazard-operations.ts";

const marker = /^\s*(?:\/\/+|#|\/\*+|\*)?\s*\u26A0 HAZARD/mu;
const risk = "Callers can bypass the safety checks at the declared entry.";

const validate = Effect.fn("tenet.packs.validate")(function* (check: Inspection, hazard: Hazard) {
  const { path } = hazard;
  if (!unsafe.test(path)) check.fail(path, "Hazard outside unsafe/ or unsafe_/ " + hazard.id, risk);
  const text = yield* check.text(path);
  if (text === null) check.fail(path, "Stale allowance for missing hazard " + hazard.id, risk);
  else if (!marker.test(text)) check.fail(path, "Missing ⚠ HAZARD marker for " + hazard.id, risk);
  if (!hazard.tests?.containment?.length || !hazard.tests.failure?.length)
    check.fail(
      path,
      "Missing containment or failure tests for " + hazard.id,
      "The boundary has no focused test evidence.",
    );
  yield* callers(check, hazard);
});

const callers = Effect.fn("tenet.packs.callers")(function* (
  check: Inspection,
  { path, entry, id }: Hazard,
) {
  const { read, snapshot, graph } = check.ctx;
  const safe = yield* read.get(snapshot.file, entry);
  if (!safe || safe.mode === "symlink" || unsafe.test(entry) || check.declared(entry))
    check.fail(entry, "Missing or unsafe entry for " + id, risk);
  const owner = check.resolved(yield* read.get(graph.owner, path));
  if (owner?.entries.includes(path)) check.fail(path, "Public package entry exposes " + path, risk);
  const callers = check.resolved(yield* read.get(graph.reverse, path));
  for (const caller of callers) {
    if (caller === entry) continue;
    const edges = check.resolved(yield* read.get(graph.imports, caller));
    if (edges.some((e) => e.to === path && !e.typeOnly && !e.erased))
      check.fail(caller, "Unauthorized caller of " + path, risk);
  }
});

const boundary = Effect.fn("tenet.packs.boundary")(function* (check: Inspection, path: string) {
  if (check.declared(path)) return;
  if (unsafe.test(path)) {
    check.fail(path, "Undeclared unsafe file " + path, risk);
    const text = yield* check.text(path);
    if (text !== null && !marker.test(text))
      check.fail(path, "Missing ⚠ HAZARD marker for " + path, risk);
  } else if (source.test(path)) {
    const text = yield* check.text(path);
    if (text && marker.test(text))
      check.fail(path, "Stray ⚠ HAZARD marker outside unsafe/ or unsafe_/", risk);
  }
});

const scan = Effect.fn("tenet.packs.scan")(function* (
  check: Inspection,
  declarations: readonly Hazard[],
) {
  const { read, snapshot } = check.ctx;
  const files = new Map<string, FileOperations>();
  const incomplete = new Set<string>();
  for (const path of yield* read.get(snapshot.glob, "**/*")) {
    yield* boundary(check, path);
    if (!declarations.length || !source.test(path)) continue;
    const { value: file, gaps } = yield* operations(check, path);
    if (gaps.some((gap) => !gap.startsWith("Global script scope in "))) incomplete.add(path);
    if (file) files.set(path, file);
  }
  return { files, incomplete };
});

export const hazards = Effect.fn("tenet.packs.hazards")(function* (check: Inspection) {
  const declarations = check.ctx.policy.config?.hazard ?? [];
  const result = yield* scan(check, declarations);
  const { files } = result;
  const index = forwarding(files.values());
  const matches = [];
  const calls = [];
  for (const hazard of declarations) {
    yield* validate(check, hazard);
    const { ops, call } = allowance(check, hazard, result);
    matches.push(...ops);
    if (call) calls.push({ hazard: hazard.id, ...call });
    const raw = files.get(hazard.path);
    if (raw) leaks(check, raw, index);
  }
  check.support.hazards = declarations.map((h) => h.id);
  check.support.operations = matches.map((op) => op.id);
  check.support.calls = calls;
  copies(check, files.values(), declarations);
});
