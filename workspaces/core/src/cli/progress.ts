import { Effect } from "effect";
import type { Inventory } from "../contracts/index.ts";
import {
  decodeEvidence,
  StoredProof,
  type Progress,
  type Sealed,
  type Timing,
} from "../evidence/index.ts";
import type { Format } from "./definitions.ts";
import { CliIO, type CliIoError } from "./io.ts";
import { progress } from "./render/jsonl.ts";

const remaining = Effect.fnUntraced(function* (
  sealed: Sealed,
  pending: Set<string>,
  publish: (data: Progress) => Effect.Effect<void>,
) {
  for (const row of sealed.report.obligations) {
    if (!pending.delete(row.id)) continue;
    const { id, outcome } = row;
    if (row.outcome === "violated") {
      const proof = yield* decodeEvidence(StoredProof, sealed.objects.get(row.evidence[0]));
      yield* publish({ id, outcome, failures: proof.trace.value.failures });
    } else yield* publish({ id, outcome, failures: [] });
  }
});

export const liveProgress = Effect.fnUntraced(function* (
  inventory: Inventory,
  run: string,
  format: Format,
  start: number,
) {
  const io = yield* CliIO;
  if (format === "text") yield* io.err(`Checking ${inventory.items.length} obligations…\n`);
  const pending = new Set<string>(inventory.items.map((item) => item.id));
  // Historical and policy assessments can change during reconciliation.
  const immediate = new Set(
    inventory.items
      .filter((item) => item.cell === "head/head" && item.scope !== "policy")
      .map((item) => item.id),
  );
  let first: number | undefined;
  let failure: CliIoError | undefined;
  const publish = Effect.fnUntraced(
    function* (data: Progress) {
      if (data.outcome === "violated") {
        first ??= performance.now() - start;
        if (format === "text") {
          for (const f of data.failures)
            yield* io.err(`${f.path} (${f.line}, ${f.column}) ${f.message}\n`);
        }
      }
      if (format === "jsonl") yield* io.out(progress(run, data));
    },
    Effect.catch((error) =>
      Effect.sync(() => {
        failure ??= error;
      }),
    ),
  );
  return {
    timing(): Timing {
      const total_ms = performance.now() - start;
      return first === undefined ? { total_ms } : { total_ms, first_diagnostic_ms: first };
    },
    emit(data: Progress) {
      if (!immediate.has(data.id) || !pending.delete(data.id)) return Effect.void;
      return publish(data);
    },
    finish: Effect.fnUntraced(function* (sealed: Sealed) {
      yield* remaining(sealed, pending, publish);
      if (failure) return yield* failure;
    }),
  };
});
