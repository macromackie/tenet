import { Effect } from "effect";
import type { ChecklistDoc } from "../check/index.ts";
import type { IO } from "./definitions.ts";
import { frame, diagnostic, clean } from "./renderer.ts";
import { ioError } from "./io.ts";
export function renderer(io: IO, env: Readonly<Record<string, string | undefined>> = process.env) {
  const now = io.now ?? (() => performance.now());
  const start = now();
  const animate = io.tty && env.NO_COLOR === undefined && env.TERM !== "dumb";
  let painted = start,
    lines = 0,
    closed = false;
  let latest: ChecklistDoc | undefined;
  const seen = new Set<string>();
  function paint(content: string) {
    const up = lines > 1 ? "\x1b[" + (lines - 1) + "A" : "";
    io.err("\r" + up + "\x1b[J" + content);
    lines = content.split("\n").length;
  }
  function begin() {
    if (animate) {
      io.err("\x1b[?25l\x1b[?7l");
      paint("Tenet · discovering…");
    } else io.err("Tenet · discovering…\n");
  }
  function tick(final = false) {
    if (!latest || closed || (!final && now() - painted < 100)) return;
    if (!animate) {
      if (!final && now() - painted >= 15000 && latest.phase === "open") {
        painted = now();
        io.err(summary(latest));
      }
      return;
    }
    painted = now();
    paint(frame(latest, painted - start, ...dimensions(io)));
  }
  function emit(doc: ChecklistDoc) {
    if (closed || (latest && latest.run === doc.run && doc.version <= latest.version)) return;
    if (!animate && milestone(io, doc, seen, latest)) painted = now();
    latest = doc;
    tick();
  }
  function close() {
    if (closed) return;
    tick(true);
    closed = true;
    if (animate) io.err("\x1b[?7h\x1b[?25h\n");
  }
  return { begin, emit, close, tick, animate, snapshot: () => latest };
}
export type Renderer = ReturnType<typeof renderer>;
export const discover = Effect.fn("tenet.cli.discover")(function* (
  io: IO,
  env?: Readonly<Record<string, string | undefined>>,
) {
  const r = renderer(io, env);
  yield* Effect.acquireRelease(Effect.try({ try: r.begin, catch: ioError }), () =>
    Effect.sync(r.close),
  );
  yield* Effect.forkScoped(
    Effect.forever(
      Effect.sleep(r.animate ? 100 : 1000).pipe(Effect.andThen(Effect.sync(() => r.tick()))),
    ),
  );
  return r;
});

function summary(doc: ChecklistDoc) {
  const active = doc.batches.filter(
    (b) => b.status === "assigned" || b.status === "reported",
  ).length;
  const settled = doc.rows.filter((r) => r.settled).length;
  const probes = doc.activity.targets.filter(
    (t) => !doc.settledProbes.some((p) => p.target === t),
  ).length;
  return `${doc.run}  ${settled}/${doc.rows.length} settled · ${active} active workers · ${probes} pending probes\n`;
}
function milestone(io: IO, doc: ChecklistDoc, seen: Set<string>, prior?: ChecklistDoc) {
  if (!prior)
    io.err(
      clean(
        doc.run +
          "  " +
          doc.activity.scope +
          " against " +
          doc.activity.comparison +
          " · " +
          doc.rows.length +
          " rows",
      ) + "\n",
    );
  for (const { id, line } of diagnostic(doc))
    if (!seen.has(id)) {
      seen.add(id);
      io.err(line + "\n");
    }
  const events = workers(doc, prior);
  if (events.length) io.err(clean(doc.run + "  " + events.join(" · ")) + "\n");
  if (countsChanged(doc, prior)) {
    io.err(summary(doc));
    return true;
  }
  return events.length > 0;
}
function countsChanged(doc: ChecklistDoc, prior?: ChecklistDoc) {
  const settled = doc.rows.filter((r) => r.settled).length;
  const previous = prior?.rows.filter((r) => r.settled).length ?? 0;
  return (
    doc.phase === "closed" ||
    settled !== previous ||
    doc.settledProbes.length !== (prior?.settledProbes.length ?? 0)
  );
}
function workers(doc: ChecklistDoc, prior?: ChecklistDoc) {
  const events = [];
  for (const b of doc.batches) {
    const before = prior?.batches.find((p) => p.id === b.id);
    if (!before) events.push(`${b.worker} started ${b.role} ${b.id} (${b.parts.length} claims)`);
    if (before?.status === b.status || (b.status !== "done" && b.status !== "expired")) continue;
    const status = b.status === "done" ? "completed" : "expired";
    events.push(`${b.worker} ${b.id} ${status} (${b.reports.length} reports)`);
  }
  return events;
}
function dimensions(io: IO): [number, number] {
  return [io.columns?.() || 80, io.rows?.() || 24];
}
