import { Effect } from "effect";
import type { NativeExecution } from "../mechanical/index.ts";
import type { Inventory } from "../contracts/index.ts";
import {
  decodeEvidence,
  isComparison,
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
  if (!pending.size) return;
  const { objects } = sealed;
  for (const row of sealed.report.obligations) {
    if (!pending.delete(row.id)) continue;
    const { id, outcome } = row;
    if (row.outcome === "violated") {
      const proof = yield* decodeEvidence(StoredProof, objects.get(row.evidence[0]));
      yield* publish({ id, outcome, failures: proof.trace.value.failures });
    } else yield* publish({ id, outcome, failures: [] });
  }
});

function targetLine(
  data: Progress & Partial<NativeExecution>,
  item: Inventory["items"][number] | undefined,
) {
  if (!item || !data.tool || data.outcome === "holds") return "";
  const cache = data.reused ? "hit" : "miss";
  const exit = data.exit_code == null ? "no exit code" : "exit " + data.exit_code;
  return `Completed target ${data.tool} ${item.target} [${item.cell}] · cache ${cache} · ${exit}\n`;
}

function reporter(
  io: typeof CliIO.Service,
  run: string,
  format: Format,
  start: number,
  human: boolean,
  inventory: Inventory,
) {
  const items = new Map(inventory.items.map((item) => [item.id, item]));
  const announced = new Set<string>();
  const announce = (data: Progress) => {
    const f = data.failures[0];
    const clause = items.get(data.id)?.clause;
    if (!f || !clause || announced.has(clause)) return Effect.void;
    announced.add(clause);
    return io.err(`${f.path} (${f.line}, ${f.column}) ${f.message}\n`);
  };
  let first: number | undefined;
  let failure: CliIoError | undefined;
  const publish = Effect.fnUntraced(
    function* (data: Progress & Partial<NativeExecution>, immediate = true) {
      const line = targetLine(data, items.get(data.id));
      if (human && line) yield* io.err(line);
      if (!immediate) return;
      if (data.outcome === "violated") {
        first ??= performance.now() - start;
        if (format === "text") yield* announce(data);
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
    publish,
    get first() {
      return first;
    },
    get failure() {
      return failure;
    },
  };
}

export const liveProgress = Effect.fnUntraced(function* (
  inventory: Inventory,
  run: string,
  format: Format,
  start: number,
) {
  const io = yield* CliIO;
  const human = format === "text" || format === "json";
  const ready = performance.now();
  const planned = inventory.items.length;
  const expected = planned - inventory.items.filter(isComparison).length;
  if (human) yield* io.err(`Checking ${expected} obligations…\n`);
  const pending = new Set<string>(inventory.items.map((item) => item.id));
  // Historical and policy assessments can change during reconciliation.
  const immediate = new Set(
    inventory.items
      .filter((item) => item.cell === "head/head" && item.scope !== "policy")
      .map((item) => item.id),
  );
  const output = reporter(io, run, format, start, human, inventory);
  return {
    sealing: human ? io.err("Sealing verification results…\n") : Effect.void,
    timing(): Timing {
      const total_ms = performance.now() - start;
      const timing = { total_ms, prepare_ms: ready - start, verify_ms: total_ms - (ready - start) };
      const { first } = output;
      return first === undefined ? timing : { ...timing, first_diagnostic_ms: first };
    },
    emit(data: Progress & Partial<NativeExecution>) {
      if (!immediate.has(data.id)) return output.publish(data, false);
      if (!pending.delete(data.id)) return Effect.void;
      return output.publish(data);
    },
    finish: Effect.fnUntraced(function* (sealed: Sealed) {
      yield* remaining(sealed, pending, output.publish);
      if (output.failure) return yield* output.failure;
      const { requested } = sealed.report.coverage;
      if (human) yield* nativeTotals(io, sealed);
      if (human && (expected !== requested || (format === "text" && planned !== requested))) {
        const comparisons = sealed.manifest.comparisons?.length ?? 0;
        yield* io.err(
          `${planned} planned, ${requested} requested after reconciliation, ${comparisons} comparison records.\n`,
        );
      }
    }),
  };
});

const nativeTotals = Effect.fnUntraced(function* (io: typeof CliIO.Service, sealed: Sealed) {
  if (sealed.report.schema === "tenet.check/2" && sealed.report.native?.planned) {
    const { targets, reused, planned } = sealed.report.native;
    const tools = [...new Set(targets.map((t) => t.tool))].join(", ");
    yield* io.err(`Native targets · ${tools} · ${reused}/${planned} cache hits\n`);
  }
});
