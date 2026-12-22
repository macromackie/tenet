import { Effect } from "effect";
import type { Project, View } from "../contracts/index.ts";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import { toolsError } from "./errors.ts";
import type { Diagnostic } from "./receipt.ts";

type MoveRequest = { project: Project; paths: Set<string> };
export const verifiedMoves = Effect.fnUntraced(function* ({ project, paths }: MoveRequest) {
  const moves = new Map<string, string>();
  for (const { before, after, match } of project.revision.changes) {
    if (match !== "exact" || !before || !after || !paths.has(after.path)) continue;
    const baseline = yield* project.base.graph.owner(before.path);
    const candidate = yield* project.head.graph.owner(after.path);
    if (baseline.gaps.length + candidate.gaps.length) continue;
    if (baseline.value?.manifest !== candidate.value?.manifest) continue;
    moves.set(after.path, before.path);
    paths.add(before.path);
  }
  return moves;
}, Effect.mapError(toolsError));

type Observations = {
  view: View;
  identities: ReadonlyMap<Diagnostic, readonly string[]>;
  evidence: { diagnostics: readonly Diagnostic[] };
};
type Occurrence = { diagnostic: Diagnostic; observations: Observations };

export function occurrenceKeys({ diagnostic, observations }: Occurrence) {
  const { subject, code, location, consequence, anchor } = diagnostic;
  const path = code === "universal@2#folder-dag" ? null : (location?.path ?? "");
  const triggers = observations.identities.get(diagnostic) ?? [anchor.trim().replace(/\s+/gu, " ")];
  return triggers.map((trigger) => JSON.stringify([subject, path, code, consequence, trigger]));
}

type Move = { baseline: Observations; subject: string; diagnostic: Diagnostic };
export function movedOccurrence({ baseline, subject, diagnostic }: Move) {
  return baseline.evidence.diagnostics.find(
    (original) =>
      original.subject === subject &&
      original.code === diagnostic.code &&
      original.location?.line === diagnostic.location?.line &&
      original.location?.column === diagnostic.location?.column &&
      original.observed === diagnostic.observed,
  );
}

type Site = Occurrence & { opposite: View };
const changedFunction = Effect.fnUntraced(function* ({ diagnostic, observations, opposite }: Site) {
  const at = diagnostic.location;
  if (!at || at.path !== diagnostic.subject) return;
  const metrics = yield* observations.view.graph.metrics(at.path);
  if (metrics.gaps.length) return;
  const fn = metrics.value?.symbols.find(
    (symbol) =>
      symbol.shape === "function" && symbol.line <= at.line && at.line < symbol.line + symbol.lines,
  );
  if (!fn) return;
  if (opposite.snapshot.file(at.path)) {
    const peer = yield* opposite.graph.metrics(at.path);
    if (peer.gaps.length || !peer.value) return;
    if (peer.value.symbols.some((symbol) => symbol.semanticKey === fn.semanticKey)) return;
  }
  return { fn, at };
});

const extraction = Effect.fnUntraced(function* (site: Site) {
  const symbol = yield* changedFunction(site);
  if (!symbol) return;
  const { diagnostic, observations } = site;
  const { graph } = observations.view;
  const { fn, at } = symbol;
  const owner = yield* graph.owner(at.path);
  const source = yield* graph.source(at.path);
  if (!fn.semanticKey || owner.gaps.length + source.gaps.length || !source.value) return;
  const lines = source.value.split(/\r\n?|\n/u).slice(fn.line - 1, fn.line - 1 + fn.lines);
  const text = lines.filter(Boolean).join("\n");
  const row = lines.slice(0, at.line - fn.line).filter(Boolean).length;
  const count = observations.identities.get(diagnostic)?.length ?? 1;
  const column = at.line === fn.line ? at.column - fn.column : at.column;
  const trigger = [
    diagnostic.code,
    diagnostic.consequence,
    diagnostic.observed,
    row,
    column,
    count,
  ];
  const body = text.replace(/^export\s+/u, "");
  return fingerprint([owner.value?.manifest ?? null, fn.name, body, trigger]);
});

type Transfers = {
  baseline: Observations;
  candidate: Observations;
  moves: ReadonlyMap<string, string>;
};
export const transferCandidates = Effect.fnUntraced(function* ({
  baseline,
  candidate,
  moves,
}: Transfers) {
  const candidates = new Map<Digest, Diagnostic[]>();
  const movedPaths = new Set(moves.values());
  for (const diagnostic of baseline.evidence.diagnostics) {
    if (
      !diagnostic.code.startsWith("typescript@2#") ||
      diagnostic.code.endsWith("#filename-grammar")
    )
      continue;
    if (movedPaths.has(diagnostic.subject)) continue;
    const key = yield* extraction({ diagnostic, observations: baseline, opposite: candidate.view });
    if (key) candidates.getOrInsertComputed(key, () => []).push(diagnostic);
  }

  return Effect.fnUntraced(function* (diagnostic: Diagnostic) {
    if (!candidates.size || moves.has(diagnostic.subject)) return;
    const key = yield* extraction({ diagnostic, observations: candidate, opposite: baseline.view });
    return key ? candidates.get(key)?.pop() : undefined;
  });
});
