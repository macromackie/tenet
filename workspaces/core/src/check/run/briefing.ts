import { Effect } from "effect";
import type { Change } from "../../snapshot/index.ts";
import type { HistoryCitation } from "../evidence/evidence-records.ts";
import type { CheckReport } from "../history/report-schemas.ts";
import type { ChecklistRow } from "../checklist/checklist-document.ts";
import { problem } from "../evidence/check-errors.ts";

type BriefInput = {
  hint?: string;
  recheck?: boolean;
  independent?: readonly string[];
  scope?: CheckReport["scope"];
  changes: readonly Change[];
  git?: readonly Change[];
  open?: readonly (object | string)[];
  probes?: readonly string[];
  prior: CheckReport | null;
  rows: readonly ChecklistRow[];
  pointers: readonly HistoryCitation[];
};
type Counter = (value: string) => number;
function section(
  title: string,
  records: readonly (object | string)[],
  limit: number,
  count: Counter,
) {
  let text = title + "\n";
  for (const [idx, record] of records.entries()) {
    const next = text + JSON.stringify(record) + "\n";
    const suffix = idx + 1 === records.length ? "" : overflow(idx + 1, records.length);
    if (count(next + suffix) > limit) return text + overflow(idx, records.length);
    text = next;
  }
  return text;
}
function overflow(index: number, total: number) {
  return "+" + (total - index) + " · cursor " + index + "\n";
}
function history({ changes, prior, pointers, rows }: BriefInput) {
  if (!prior) return ["No verified prior check"];
  const paths = new Set(changes.flatMap((c) => [c.before?.path, c.after?.path]));
  const open = new Set(rows.filter((r) => !r.settled).map((r) => r.id));
  const findings = prior.findings.toSorted(
    (a, b) =>
      Number(b.blocking) - Number(a.blocking) ||
      Number(paths.has(b.location?.path)) - Number(paths.has(a.location?.path)) ||
      a.id.localeCompare(b.id),
  );
  const result = findings.map(
    (f) =>
      prior.run +
      "/" +
      f.id +
      " · " +
      (f.location?.path ?? f.subject) +
      " · " +
      f.code +
      " · " +
      f.observed,
  );
  for (const p of pointers)
    result.push(
      [p.run, p.finding, p.worker, "conversation", p.conversation, "entry", p.entry, p.call]
        .filter((x) => x !== null)
        .join(" "),
    );
  for (const g of prior.gaps) result.push([prior.run, g.claim, g.reason].join(" "));
  for (const c of prior.claims)
    if (open.has(c.row))
      result.push([c.origin?.run ?? prior.run, c.clause, c.state, c.evidence.join(",")].join(" "));
  return result;
}
function changes(changes: readonly Change[]) {
  return changes.map((c) => {
    const names = [
      ...new Set(
        [c.before, c.after].flatMap((m) =>
          m
            ? [m.path + (m.lane === "generated" ? (m.entry ? " (generated)" : " (absent)") : "")]
            : [],
        ),
      ),
    ];
    return c.kind + " " + names.join(" → ");
  });
}
const first = "Previous → current · read diff(previous) · Git comparison read diff(base)";
const second = "Verified history · read original entries";
const third = "Reopened · checklist for reviewable claims";
function priorContext(input: BriefInput, count: Counter, reasons: string[]) {
  if (!input.prior) return "";
  const a = section(first, changes(input.changes), input.open ? 450 : 1000, count);
  const b = section(second, history(input), input.open ? 700 : 2000, count);
  const c = section(third, reasons, input.open ? 400 : 1000, count);
  return a + b + c;
}
function byRow(open: NonNullable<BriefInput["open"]>) {
  const counts = new Map<string, number>();
  for (const item of open) {
    if (typeof item === "object" && "row" in item && typeof item.row === "string")
      counts.set(item.row, (counts.get(item.row) ?? 0) + 1);
  }
  return [...counts].map(([row, n]) => row + " × " + n);
}
function independentAction({ independent, recheck }: BriefInput, count: number) {
  if (!independent?.length || (count > 2 && !recheck)) return;
  const targets =
    independent.length <= 16
      ? "claims:" + JSON.stringify(independent)
      : 'selection:"pending-semantic"';
  return (
    "First have fresh workers independently check the trigger and a neighboring case. " +
    "delegate({" +
    targets +
    ',partition:"claim",probes:"start-required",confirmation:"on-proposal"})\n'
  );
}
function firstAction(input: BriefInput) {
  const { open, probes = [] } = input;
  if (!open) return "";
  if (!open.length)
    return probes.length
      ? "Await probe({pending:true,wait:true}), then call finish({}) alone.\n"
      : "Call finish({}) alone.\n";
  const targeted = independentAction(input, open.length);
  if (targeted) return targeted;
  if (open.length <= 2)
    return probes.length
      ? "Review directly. Batch policy and source reads with probe({pending:true,wait:false}) on turn one.\n"
      : "Review directly. Batch policy and source reads on turn one.\n";
  return 'On turn one call delegate({selection:"pending-semantic",partition:"auto",probes:"start-required",confirmation:"on-proposal"}) once.\n';
}
function packet(input: BriefInput, count: Counter, reasons: string[]) {
  const open = input.open;
  const git = input.git ?? [];
  const files = git.length
    ? section("Git changes · read diff(base)", changes(git), 520, count)
    : "";
  const tail = (files + priorContext(input, count, reasons)).replace(/b3:[a-f0-9]{64}/gu, "…");
  if (!open) return (input.scope ? "Scope " + input.scope + "\n" : "") + tail;
  const probes = input.probes ?? [];
  const probesOnly = open.length === 0;
  const pending = section("Pending probes (" + probes.length + ")", probes, 720, count);
  const title = "Scope " + (input.scope ?? "changed") + " · Semantic claims (" + open.length + ")";
  const groups = section(title, byRow(open), Math.min(1250, 3700 - count(pending + tail)), count);
  const preview = probesOnly
    ? ""
    : section(
        "Claim preview · checklist for details",
        open,
        3950 - count(groups + pending + tail),
        count,
      );
  return groups + preview + pending + tail;
}
export const brief = Effect.fn("tenet.check.brief")(function* (
  input: BriefInput,
  tokenizer: Counter,
) {
  const prefix = firstAction(input) + (input.hint ?? "");
  const minimal =
    prefix +
    (input.scope ? "Scope " + input.scope + "\n" : "") +
    (input.prior
      ? [first, second, third]
      : ["Git comparison read diff(base)", "Semantic claims and pending probes · checklist"]
    ).join("\n") +
    "\n";
  return yield* Effect.try({
    try: () => {
      function count(s: string) {
        const n = tokenizer(s);
        if (!Number.isSafeInteger(n) || n < 0) return Infinity;
        return Math.max(n, Buffer.byteLength(JSON.stringify(s)));
      }
      const reasons = input.rows
        .filter((r) => !r.settled)
        .flatMap((r) => r.why.map((w) => r.id + " · " + w.detail));
      const text = prefix + packet(input, (s) => count(prefix + s), reasons);
      return count(text) <= 4000 ? text : minimal;
    },
    catch: () => problem("Tokenizer unavailable"),
  }).pipe(Effect.catch(() => Effect.succeed(minimal)));
});
