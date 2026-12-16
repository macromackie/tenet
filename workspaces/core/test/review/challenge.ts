import { fauxToolCall as call, type TranscriptContext } from "@earendil-works/pi-ai";
import { pass, reply, results, source } from "./harness.ts";

export function tools(ctx: TranscriptContext) {
  return ctx.messages.flatMap((m) =>
    m.role === "system" ? (m.toolsAdded?.map((t) => t.name) ?? []) : [],
  );
}
export function assignment(ctx: TranscriptContext) {
  const m = ctx.messages.find((m) => m.role === "user");
  if (!m || m.role !== "user") return;
  const text =
    typeof m.content === "string"
      ? m.content
      : m.content.flatMap((b) => (b.type === "text" ? b.text : [])).join("");
  return JSON.parse(text);
}
export function coordinator(ctx: TranscriptContext) {
  const [list, ...delegated] = results(ctx).map((s) => JSON.parse(s));
  if (!list) return reply(call("checklist", {}));
  if (!delegated.length) {
    const work = list.items.filter(
      (i: { row: string; state: string }) => i.row === "mail" && i.state === "running",
    );
    return reply(
      ...work.map(({ id }: { id: string }) =>
        call("delegate", { role: "reviewer", claims: [id], tier: "fast" }),
      ),
    );
  }
  const proposals = delegated.flatMap((d) => d.proposals ?? []);
  const due = proposals.filter(
    (p) =>
      p.status === "open" &&
      !proposals.some((other) => other.id === p.id && other.status === "confirmed"),
  );
  if (due.length)
    return reply(...due.map((p) => call("delegate", { role: "challenger", proposal: p.id })));
  const accept = delegated
    .flatMap((d) => d.reports ?? [])
    .filter((d) => d.outcome === "pass")
    .map((d) => d.id);
  return reply(call("finish", { accept, decide: [] }));
}
function pendingCompiler(
  tools: { id: string; name: string }[],
  consult: boolean,
  responses: number,
) {
  if (!consult || responses) return;
  return tools.find((t) => t.name === "tsc");
}
export function worker(ctx: TranscriptContext, red: boolean | "source", consult = true) {
  const { batch, work } = assignment(ctx);
  const [{ claim, subjects }] = work;
  const outputs = results(ctx).map((s) => JSON.parse(s));
  const compiler = pendingCompiler(work[0].tools, consult, outputs.length);
  if (compiler) return reply(call("probe", { target: compiler.id, wait: true }));
  const [policy, file] = outputs.filter((r) => r.location);
  if (!policy) return reply(call("read", { kind: "policy", claim }));
  if (!file) return reply(call("read", { kind: "file", claim, path: "mail.ts" }));
  const decision = pass(claim, [...policy.refs, ...file.refs]);
  const blind = JSON.stringify(ctx).includes("Independently investigate");
  const name = work[0].clause.split("#")[1];
  const line = file.text.replace(/^\d+(?::\d+)?\|/u, "");
  const defect = {
    subject: subjects[0].id,
    location: file.location,
    anchor: red === "source" ? line : source,
    code: red === "source" ? name : "repeat",
    observed: "twice",
    expected: "once",
    consequence: "duplicate",
    guidance: blind ? "new investigation" : "PRIVATE_REVIEWER_NARRATIVE",
  };
  const failure = {
    ...decision,
    outcome: blind ? "confirmed" : "proposeFailure",
    defects: [defect],
  };
  const violation = defective(red, line, name);
  const decisions = violation ? [failure] : [decision];
  return reply(call("report", { batch, decisions, final: true }));
}
export function parallel(ctx: TranscriptContext) {
  return tools(ctx).includes("delegate") ? coordinator(ctx) : worker(ctx, true);
}
export function partial(ctx: TranscriptContext) {
  const responses = results(ctx).map((t) => JSON.parse(t));
  if (tools(ctx).includes("delegate")) {
    const [list, delegate] = responses;
    if (!list) return reply(call("checklist", {}));
    if (!delegate)
      return reply(
        call("delegate", {
          role: "reviewer",
          tier: "standard",
          claims: list.items.map((c: { id: string }) => c.id),
        }),
      );
    return reply(
      call("finish", { accept: delegate.reports.map((r: { id: string }) => r.id), decide: [] }),
    );
  }
  const { batch, work } = assignment(ctx);
  const index = responses.filter((d) => d.ok).length;
  const claim = work[index].claim;
  const [policy, file] = responses.filter((r) => r.claim === claim);
  if (!policy) return reply(call("read", { kind: "policy", claim }));
  if (!file) return reply(call("read", { kind: "file", claim, path: "mail.ts" }));
  return reply(
    call("report", {
      batch,
      decisions: [pass(claim, [...policy.refs, ...file.refs])],
      final: index === 1,
    }),
  );
}

function defective(red: boolean | "source", line: string, name: string) {
  return red === "source" ? line.includes(name + "=0") : red && name === "send";
}
